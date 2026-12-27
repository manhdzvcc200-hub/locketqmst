package app.locketqmst.mobile

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test

class TimelineDataTest {
    private fun page(vararg ids: String, cursor: String? = null) = json(
        "moments" to JSONArray(ids.map { json("id" to it,"userId" to "friend") }),
        "cursor" to cursor, "hasMore" to (cursor != null)
    )

    @Test fun switchesFromLatestToMixedHistoryAndSkipsDuplicatePages() = runBlocking {
        val paths = mutableListOf<String>()
        val latest = TimelineData.latest(page("a",cursor="next/1"))
        val second = latest.append { path ->
            paths += path
            page("b","a").put("cursor", "sync-only")
        }
        val third = second.append { path ->
            paths += path
            if (path == "history?limit=18") page("a","b",cursor="next/1") else page("b","c")
        }
        assertEquals(listOf("feed?limit=18&cursor=next%2F1", "history?limit=18", "history?limit=18&cursor=next%2F1"), paths)
        assertEquals(listOf("a","b","c"),third.page.items.map { it.id })
        assertNull(third.next)
        assertSame(third, third.append { error("Should not load again") })
        assertEquals(listOf("a"), latest.page.items.map { it.id })
    }

    @Test fun emptyLatestContinuesAndRepeatedHistoryCursorStops() = runBlocking {
        val initial = TimelineData.latest(page())
        val first = initial.append { page("a",cursor="one") }
        var calls = 0
        val final = first.append { page("a",cursor=if (++calls == 1) "two" else "one") }
        assertNull(final.next)
        assertEquals(2,calls)
        assertEquals("a",final.page.items.single().id)
    }

    @Test fun duplicateHistoryPagesHaveABoundedRetryBudgetAndPreserveProgress() = runBlocking {
        var calls = 0
        val result = TimelineData.latest(page("a")).append { page("a",cursor=(++calls).toString()) }
        assertEquals(4,calls)
        assertEquals("history?limit=18&cursor=4",result.next?.endpoint)
        val recovered = result.append { page("b") }
        assertEquals(listOf("a","b"),recovered.page.items.map { it.id })
    }

    private val own = Moment("photo",Person("me","Tôi"),"","")
    private fun data() = json("momentId" to own.id, "viewCount" to 2, "viewersLocked" to false,
        "viewers" to JSONArray().put(json("uid" to "an", "name" to "An")).put(json("userId" to "an"))
            .put(json("userId" to "linh", "name" to "Linh")),
        "reactions" to JSONArray().put(json("id" to "document-1", "userId" to "an", "reaction" to "❤️")))

    @Test fun onlyAuthorizedOwnerGetsNamesAndReactorIdsAreNotDocumentIds() {
        val full = readPhotoActivity(data(),own,"me",true)
        assertEquals(listOf("An","Linh"),full.viewers.map { it.person.name })
        assertEquals("An",full.reactions.single().person.name)
        for (limited in listOf(readPhotoActivity(data(),own,"me",false),
            readPhotoActivity(data().put("viewersLocked",true),own,"me",true),
            readPhotoActivity(data().apply {remove("viewersLocked")},own,"me",true))) {
            assertTrue(limited.viewers.isEmpty() && limited.locked)
            assertEquals(2,limited.count)
            assertEquals("an",limited.reactions.single().person.id)
            assertNotEquals("An",limited.reactions.single().person.name)
        }
    }

    @Test fun mismatchedOwnerPhotoOrMissingCountCannotBecomeZeroViews() {
        assertThrows(AppError::class.java) {readPhotoActivity(data(),own,"someoneElse",true)}
        assertThrows(AppError::class.java) {readPhotoActivity(data().put("momentId","other"),own,"me",true)}
        for (value in listOf(null, -1, 2.1, "0", true)) {
            assertThrows(AppError::class.java) {readPhotoActivity(data().put("viewCount",value),own,"me",true)}
        }
        val partial = readPhotoActivity(data().put("warnings",JSONArray().put(json("message" to "partial")))
            .put("reactions",JSONArray()),own,"me",true)
        assertEquals(2,partial.viewers.size)
        assertTrue(partial.warning.isNotBlank())
    }
}
