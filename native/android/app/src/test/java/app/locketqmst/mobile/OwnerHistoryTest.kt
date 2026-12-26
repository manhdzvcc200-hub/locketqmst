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
