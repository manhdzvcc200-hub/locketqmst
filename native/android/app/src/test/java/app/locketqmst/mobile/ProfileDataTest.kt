package app.locketqmst.mobile

import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant

class ProfileDataTest {
    private fun post(id:String,owner:String="me",whenPosted:String="2026-12-25T17:30:00.367Z")=
        Moment(id,Person(owner,owner),"",whenPosted)

    @Test fun profilePinsUseOnlyStableIds() {
        assertEquals(listOf("a","b","c","d"),readPins("""["a","a",1,"b",null,"c","d","e"]"""))
        assertTrue(readPins("broken").isEmpty())
        val pins=listOf("a","b","c","d")
        assertEquals(pins,togglePin(pins,"me",post("another")))
        assertEquals(pins,togglePin(pins,"me",post("a","friend")))
        assertEquals(listOf("b","c","d"),togglePin(pins,"me",post("a")))
        assertEquals(listOf("a","b"),togglePin(listOf("b"),"me",post("a")))
    }
    @Test fun profileFiltersKeepOwnerPhotosAndVietnamDates() {
        val data=ProfileAlbum(listOf(post("a","other"),post("a"),post("b",whenPosted="2026-12-25T16:58:00Z"),
            post("c",whenPosted=""),post("b")),"me",listOf("b","missing"))
        assertEquals(listOf("b","a","c"),data.visible(AlbumFilter.ALL,null).map { it.id })
        assertEquals(listOf("b"),data.visible(AlbumFilter.PINNED,null).map { it.id })
        assertEquals(listOf("missing"),data.missing)
        assertEquals(listOf("2026-12-26","2026-12-25"),data.days)
        assertEquals(listOf("me"),data.visible(AlbumFilter.DATE,"2026-12-26").map { it.author.id })
        assertTrue(data.visible(AlbumFilter.DATE,null).isEmpty())
    }
    @Test fun profileViewsRespectPermissionsAndFiveMinuteCache() {
        val raw=json("count" to 2,"viewers" to JSONArray().put(json("id" to "an")).put(json("id" to "an")).put(json("id" to "")))
        assertTrue(profileVisits(raw,false,20)!!.people.isEmpty())
        val sample=profileVisits(raw,true,20)!!
        assertEquals(2,sample.count); assertEquals(1,sample.people.size)
        assertTrue(sample.fresh(100));assertFalse(sample.fresh(19));assertFalse(sample.fresh(300020))
        for(value in listOf(-1,"0",true,1.2)) assertNull(profileVisits(json("count" to value),true,0))
    }
    @Test fun membershipIsVerifiedAndExpires() {
        val raw=json("membershipTier" to "gold", "verifiedMembershipTier" to "free")
        assertFalse(ProfileAccess.read(raw).valid())
        raw.put("verifiedMembershipTier","diamond").put("verifiedTierExpiresAt","2026-12-26T00:00:00Z")
        val access=ProfileAccess.read(raw)
        assertTrue(access.valid(Instant.parse("2026-12-25T23:59:59Z")))
        assertFalse(access.valid(Instant.parse("2026-12-26T00:00:00Z")))
        assertFalse(ProfileAccess.read(raw.put("verifiedTierExpiresAt","oops")).valid())
    }
}
