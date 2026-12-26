package app.locketqmst.mobile

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OwnerHistoryTest {
    private fun row(id: String, author: String) = json("id" to id, "userId" to author)

    private fun page(vararg rows: JSONObject, cursor: String? = null) = json(
        "moments" to JSONArray(rows.toList()), "cursor" to cursor, "hasMore" to (cursor != null)
    )

    @Test fun bootstrapSuppliesTheFirstOwnerPageAndItsPagingCursor() {
        val initial = PhotoPage()
        val raw = page(row("one", "self"), cursor="own-2").put("ownerId", "self")
        val first = requireNotNull(initial.bootstrapHistory(raw, "self", false))
        assertTrue(first.loaded)
        assertEquals("own-2", first.cursor)
        val more = first.applyResponse(page(row("two", "self")), more=true, authorID="self")
        assertEquals(listOf("one", "two"), more.items.map { it.id })
        assertNull(more.bootstrapHistory(raw, "self", false))
        assertNull(initial.bootstrapHistory(raw, "self", true))
        val empty = initial.bootstrapHistory(page().put("ownerId", "self"), "self", false)
        assertTrue(empty?.loaded == true && empty.items.isEmpty())
    }

    @Test fun unverifiedOrIncompleteBootstrapPagesFallBackToNormalHistory() {
        fun own() = page(row("one", "self")).put("ownerId", "self")
        for (data in listOf(page(row("one", "self")), own().put("ownerId", "friend"),
            page(row("x", "friend")).put("ownerId", "self"), own().put("hasMore", true),
            own().put("hasMore", true).put("cursor", "cursor\ninvalid"),
            own().put("hasMore", true).put("cursor", 1234),
            own().put("hasMore", true).put("cursor", "a".repeat(4097)),
            own().put("moments", "invalid"), own().put("warning", "partial"),
            own().put("error", true), own().put("hasMore", "false"), own().put("cursor", "foreign"))) {
            assertNull(PhotoPage().bootstrapHistory(data, "self", false))
        }
    }

    @Test fun authorFilterRunsBeforeDeduplicationAndLeavesFeedAlone() {
        val raw = page(row("friend-only", "friend"), row("shared", "friend"), row("shared", "self"),
            json("id" to "missing-user"), row("", "self"), cursor = "own-2")
        val mine = PhotoPage().applyResponse(raw, authorID = "self")
        val feed = PhotoPage().applyResponse(raw)
        assertEquals("friend-only", feed.items.first().id)
        assertEquals("shared", mine.items.single().id)
        assertEquals("self", mine.items.single().author.id)
        assertEquals("own-2", mine.cursor)
    }

    @Test fun paginationSkipsFriendsOverlapsAndRepeatedCursors() {
        val first = PhotoPage().applyResponse(page(row("one", "self"), cursor = "next"), authorID = "self")
        val second = page(row("one", "self"), row("two", "friend"), row("three", "self"), cursor = "next")
        val merged = first.applyResponse(second, more = true, authorID = "self")
        assertEquals(listOf("one", "three"), merged.items.map { it.id })
        assertNull(merged.cursor)
        assertEquals("next", first.cursor)
    }

    @Test fun refreshReplacesThePreviousPageEvenWhenOnlyFriendsRemain() {
        val first = PhotoPage().applyResponse(page(row("one", "self"), cursor = "next"), authorID = "self")
        val refreshed = first.applyResponse(page(row("two", "friend")), authorID = "self")
        assertTrue(refreshed.loaded && refreshed.items.isEmpty())
        assertNull(refreshed.cursor)
    }

    @Test(expected = AppError::class) fun malformedHistoryIsNotAnEmptyAlbum() {
        PhotoPage().applyResponse(json("moments" to "invalid"), authorID = "self")
    }
}
