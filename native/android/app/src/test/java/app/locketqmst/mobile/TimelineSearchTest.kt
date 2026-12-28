package app.locketqmst.mobile

import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.*
import org.junit.Test

class TimelineSearchTest {
    private val owner = Person("me", "Kim Anh")
    private val friend = Person("friend", "Đặng Ánh Đào")
    private val zone = ZoneId.of("Asia/Ho_Chi_Minh")
    private val today = LocalDate.of(2026, 12, 28)
    private val movie = "https://media.example/movie.mp4"
    private val rows = listOf(
        Moment("a", Person("friend", "Tên cũ"), "Biển Đông", "2026-12-27T17:00:00Z", video = movie),
        Moment("b", owner, "Trên đồi", "2026-12-27T16:59:59Z"),
        Moment("c", owner, "Biển đêm", "2026-12-21T17:00:00Z", video = movie),
        Moment("d", friend, "Núi", "2026-12-21T16:59:59Z"),
        Moment("e", Person("other", "Cúc"), "", "2026-12-28T17:00:00Z", video = "file:///old.mp4"),
        Moment("f", owner, "", "unknown", video = "garbage")
    )
    private val search = TimelineSearch(rows, owner, listOf(friend))
    private fun ids(query: String = "", period: MomentPeriod? = null, video: Boolean = false) =
        search.matches(MomentFilter(query, period, video), today, zone).map { it.id }

    @Test fun foldsVietnameseNamesAndCaptionsUsingTheDisplayedAuthor() {
        assertEquals(listOf("a", "d"), ids("  DANG ANH DAO  "))
        assertEquals(listOf("a"), ids("biển ĐÔNG"))
        assertEquals(listOf("b"), ids("tren doi"))
        assertEquals(listOf("b", "c", "f"), ids("bạn"))
        assertEquals(listOf("b", "c", "f"), ids("kim anh"))
        assertEquals(listOf("e"), ids("cuc"))
        assertTrue(ids("Tên cũ").isEmpty())
    }

    @Test fun calendarUsesDeviceZoneAndIncludesTodayAndSixPrecedingDays() {
        assertEquals(listOf("a"), ids(period = MomentPeriod.TODAY))
        assertEquals(listOf("a", "b", "c"), ids(period = MomentPeriod.WEEK))
        val utc = search.matches(MomentFilter(period = MomentPeriod.TODAY), today, ZoneId.of("UTC"))
        assertEquals(listOf("e"), utc.map { it.id })
    }

    @Test fun videoAndDateCombineWithSearchWithoutChangingSourceOrOrder() {
        assertEquals(listOf("a", "c"), ids(video = true))
        assertEquals(listOf("c"), ids("bien dem", MomentPeriod.WEEK, true))
        assertTrue(ids("tren doi", MomentPeriod.WEEK, true).isEmpty())
        assertSame(rows, search.matches(MomentFilter("  "), today, zone))
        assertSame(rows[0], search.matches(MomentFilter("bien"), today, zone).first())
    }

    @Test fun manualAppendExpandsResultsWithoutCrossingAlbums() {
        val filter = MomentFilter("bien")
        val first = TimelineSearch(rows.take(2), owner, listOf(friend))
        val own = TimelineSearch(rows.filter { it.author == owner }, owner, listOf(friend))
        assertEquals(listOf("a"), first.matches(filter, today, zone).map { it.id })
        assertEquals(listOf("a", "c"), ids("bien"))
        assertEquals(listOf("c"), own.matches(filter, today, zone).map { it.id })
    }

    @Test fun onlyAnUnfilteredListCanPageAutomatically() {
        assertTrue(TimelineBrowse().autoPage)
        assertFalse(TimelineBrowse(grid = true).autoPage)
        assertFalse(TimelineBrowse(filter = MomentFilter()).autoPage)
        assertFalse(TimelineBrowse(grid = true, filter = MomentFilter("bien")).autoPage)
        assertFalse(TimelineBrowse(filter = MomentFilter(videosOnly = true)).autoPage)
    }
}
