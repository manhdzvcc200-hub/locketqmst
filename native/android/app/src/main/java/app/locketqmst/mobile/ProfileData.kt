package app.locketqmst.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

internal data class ProfileVisit(val id:String, val date:String)
internal data class ProfileVisits(val count:Int, val people:List<ProfileVisit>, val updatedAt:Long) {
    fun fresh(now:Long) = now - updatedAt in 0L until 300_000L
}

internal fun JSONObject.countOrNull(key:String) = (opt(key) as? Int)?.takeIf { it >= 0 }
internal fun profileVisits(raw:JSONObject, canSeePeople:Boolean, now:Long):ProfileVisits? {
    val count=raw.countOrNull("count") ?: return null
    val people=if(!canSeePeople) emptyList() else raw.rows("viewers").mapNotNull { row ->
        row.str("id").takeIf { it.isNotBlank() }?.let { ProfileVisit(it,row.str("viewedAt")) }
    }.distinctBy { it.id }.take(count)
    return ProfileVisits(count,people,now)
}

internal data class ProfileAccess(val gold:Boolean=false, val until:Instant?=null) {
    fun valid(now:Instant=Instant.now()) = gold && (until == null || until > now)
    companion object {
        fun read(raw:JSONObject):ProfileAccess {
            val tier=if (raw.has("verifiedMembershipTier")) raw.str("verifiedMembershipTier") else raw.str("membershipTier")
            val until=if(raw.isNull("verifiedTierExpiresAt")) null else runCatching {
                Instant.parse(raw.str("verifiedTierExpiresAt"))
            }.getOrNull() ?: return ProfileAccess()
            return ProfileAccess(tier in setOf("gold","diamond"),until)
        }
    }
}

internal const val MAX_PINS=4
internal fun readPins(raw:String?):List<String> = runCatching {
    val ids=JSONArray(raw ?: "[]")
    (0 until ids.length()).mapNotNull { (ids.opt(it) as? String)?.takeIf { id -> id.isNotBlank() && id.length<=256 } }
        .distinct().take(MAX_PINS)
}.getOrDefault(emptyList())

internal fun togglePin(pins:List<String>,owner:String,m:Moment):List<String> = when {
    owner.isBlank() || m.author.id!=owner || m.id.isBlank() || m.id.length>256 -> pins
    m.id in pins -> pins-m.id
    pins.size>=MAX_PINS -> pins
    else -> listOf(m.id)+pins
}

// Match the dates used by streaks and Rollcall, including around local midnight.
private val profileZone=ZoneId.of("Asia/Ho_Chi_Minh")
internal fun Moment.profileDay()=runCatching { Instant.parse(date).atZone(profileZone).toLocalDate().toString() }.getOrNull()
internal enum class AlbumFilter { ALL, PINNED, DATE }
internal class ProfileAlbum(items:List<Moment>,owner:String,private val pins:List<String>) {
    private val own=items.filter { it.author.id==owner && owner.isNotBlank() && it.id.isNotBlank() }.distinctBy { it.id }
    private val byDay=own.groupBy { it.profileDay() }
    val days=byDay.keys.filterNotNull().sortedDescending()
    private val pinned=pins.mapNotNull { id->own.firstOrNull { it.id==id } }
    val missing=pins.filter { id->pinned.none { it.id==id } }
    fun visible(filter:AlbumFilter,day:String?):List<Moment> = when (filter) {
        AlbumFilter.ALL -> pinned+own.filterNot { it.id in pins }
        AlbumFilter.PINNED -> pinned
        AlbumFilter.DATE -> day?.let { byDay[it] }.orEmpty()
    }
}

internal fun pairedDays(items:List<Moment>,owner:String,peer:String,today:java.time.LocalDate):Int {
    if(owner.isBlank() || peer.isBlank() || owner==peer) return 0
    fun days(id:String)=items.filter { it.author.id==id }.mapNotNull { it.profileDay() }.toSet()
    val both=days(owner).intersect(days(peer))
    var day=if(today.toString() in both) today else today.minusDays(1)
    var count=0
    while(day.toString() in both) { count++;day=day.minusDays(1) }
    return count
}
