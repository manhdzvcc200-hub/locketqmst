package app.locketqmst.mobile

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

internal enum class MomentPeriod(val days: Long, val title: String) {
    TODAY(1, "Hôm nay"), WEEK(7, "7 ngày")
}

internal data class MomentFilter(
    val query: String = "",
    val period: MomentPeriod? = null,
    val videosOnly: Boolean = false
) {
    val active get() = query.isNotBlank() || period != null || videosOnly
}

// Session memory only. A non-null filter also represents the open, empty search panel.
internal data class TimelineBrowse(val grid: Boolean = false, val filter: MomentFilter? = null) {
    val autoPage get() = !grid && filter == null
}

// Build once for the loaded page, not once per keystroke. Keep the same order and
// Moment objects so opening a result never changes the underlying album or cursor.
internal class TimelineSearch(private val items: List<Moment>, owner: Person?, friends: List<Person>) {
    private class Entry(val moment: Moment, val name: String, val own: Boolean) {
        val caption = moment.caption.searchKey()
        val time = runCatching { Instant.parse(moment.date) }.getOrNull()
        val video = moment.video.isNotBlank() && https(moment.video) != null
    }
    private val entries: List<Entry>
    init {
        val names = friends.associate { it.id to it.name.searchKey() }
        val ownName = owner?.name?.searchKey()
        entries = items.map { moment ->
            val own = moment.author.id == owner?.id
            val name = if (own) ownName else names[moment.author.id]
            Entry(moment, name ?: moment.author.name.searchKey(), own)
        }
    }

    fun matches(filter: MomentFilter, today: LocalDate, zone: ZoneId): List<Moment> {
        if (!filter.active) return items
        val query = filter.query.searchKey()
        val from = filter.period?.let { today.minusDays(it.days - 1).atStartOfDay(zone).toInstant() }
        val until = today.plusDays(1).atStartOfDay(zone).toInstant()
        return entries.mapNotNull { entry ->
            if (filter.videosOnly && !entry.video) return@mapNotNull null
            if (from != null && (entry.time == null || entry.time < from || entry.time >= until)) return@mapNotNull null
            entry.moment.takeIf { query in entry.caption || query in entry.name || (entry.own && query in "ban") }
        }
    }
}
