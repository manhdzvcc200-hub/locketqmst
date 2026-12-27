package app.locketqmst.mobile

import org.json.JSONObject

// /feed uses a sync token. Once latest ends, older shared photos come from
// /history with its own cursor, independent of the owner's album.
internal data class TimelineRequest(val history: Boolean = false, val cursor: String? = null) {
    val endpoint get() = (if (history) "history" else "feed") + "?limit=18" +
        (cursor?.let { "&cursor=" + encode(it) } ?: "")
}
internal data class TimelineData(
    val page: PhotoPage = PhotoPage(),
    val next: TimelineRequest? = null,
    private val seen: Set<TimelineRequest> = emptySet()
) {
    companion object {
        fun latest(raw: JSONObject) = TimelineData().accept(TimelineRequest(), raw)
    }

    private fun accept(request: TimelineRequest, raw: JSONObject): TimelineData {
        val updated = page.copy(cursor = request.cursor).applyResponse(raw, more = true)
        val read = seen + request
        val following = updated.cursor?.takeIf { it.isNotBlank() && it.length <= 4096 }
            ?.let { request.copy(cursor = it) }?.takeUnless { it in read }
            ?: if (!request.history) TimelineRequest(history = true) else null
        return TimelineData(updated, following, read)
    }

    suspend fun append(fetch: suspend (String) -> JSONObject): TimelineData {
        var result = this
        // Overlap with the first history page is normal. Bound the work even
        // if the provider keeps returning empty pages with changing cursors.
        repeat(4) {
            val request = result.next ?: return result
            result = result.accept(request, fetch(request.endpoint))
            if (result.page.items.size > page.items.size) return result
        }
        return result
    }
}

internal data class ActivityPerson(val person: Person, val date: String, val reaction: String = "")
internal data class PhotoActivity(
    val count: Int, val locked: Boolean, val viewers: List<ActivityPerson>,
    val reactions: List<ActivityPerson>, val warning: String
)

internal fun readPhotoActivity(raw: JSONObject, moment: Moment, owner: String, canViewPeople: Boolean): PhotoActivity {
    if (owner.isBlank() || moment.author.id != owner || moment.id.isBlank() || raw.str("momentId") != moment.id)
        throw AppError("Không xác nhận được khoảnh khắc của bạn.")
    val count = raw.countOrNull(if (raw.isNull("viewCount")) "count" else "viewCount")
    val viewerKey = if (raw.isNull("viewers")) "views" else "viewers"
    if (count == null || raw.optJSONArray(viewerKey) == null || raw.optJSONArray("reactions") == null)
        throw AppError("Chưa đọc được lượt xem và cảm xúc. Hãy thử lại.")
    val locked = !canViewPeople || raw.opt("viewersLocked") != false
    fun actor(row: JSONObject): Person? {
        // A reaction's own id is a document id, never a person's id.
        val id = row.str("userId").ifBlank { row.str("uid") }.takeIf { it.isNotBlank() } ?: return null
        return Person(row).copy(id = id)
    }
    val viewers = if (locked) emptyList() else raw.rows(viewerKey).mapNotNull { row ->
        actor(row)?.let { ActivityPerson(it, row.str("viewedAt")) }
    }.distinctBy { it.person.id }.take(count)
    val names = viewers.associate { it.person.id to it.person }
    val reactions = raw.rows("reactions").mapNotNull { row ->
        val person = actor(row) ?: return@mapNotNull null
        val emoji = row.str("reaction").takeIf { it.isNotBlank() } ?: return@mapNotNull null
        ActivityPerson(names[person.id]?.takeIf { it.name != "Bạn Locket" } ?: person, row.str("createdAt"), emoji)
    }
    val warning = when {
        (raw.optJSONArray("warnings")?.length() ?: 0) > 0 -> "Đã tải lượt xem nhưng chưa tải đủ cảm xúc."
        reactions.size != raw.getJSONArray("reactions").length() -> "Một số cảm xúc thiếu thông tin."
        else -> ""
    }
    return PhotoActivity(count, locked, viewers, reactions, warning)
}
