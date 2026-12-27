package app.locketqmst.mobile

import java.io.IOException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class MobileApiTest {
    private val id = "luma_session=" + "a".repeat(64)
    private val header = "$id; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000"
    private class MemoryJar:Jar {
        private var value:SessionCookie?=null
        override fun current()=value
        override fun save(cookie:SessionCookie) { value=cookie }
        override fun clear() { value=null }
    }

    @Test fun oneOwnerBootstrapServesProfileAndStoryAndPreservesTheWriteToken() = runBlocking {
        val calls=mutableListOf<String>()
        val client=MobileApi(MemoryJar()) { path,_,token,_ ->
            calls.add(path)
            when (path) {
                "bootstrap?history=mine" -> Reply(200, json("authenticated" to true,"user" to json("id" to "self"), "csrfToken" to "test",
                    "history" to json("ownerId" to "self", "moments" to org.json.JSONArray(), "hasMore" to false)),
                    header)
                "message" -> { assertEquals("test",token); Reply(200,json("ok" to true)) }
                else -> error("Unexpected extra read")
            }
        }
        val raw=client.request(OWNER_BOOTSTRAP)
        val page=requireNotNull(PhotoPage().bootstrapHistory(raw.obj("history"),"self",false))
        assertTrue(page.loaded)
        client.request("message",json("text" to "Demo"))
        assertEquals(listOf(OWNER_BOOTSTRAP,"message"),calls)
    }

    @Test fun announcementRefreshKeepsTheSessionAndDoesNotWrite() = runBlocking {
        val jar=MemoryJar()
        val calls=mutableListOf<String>()
        val message="Thông báo nhiều dòng\n"+"Một ngày đẹp trời 🌙".repeat(8)
        val client=MobileApi(jar) { path,cookie,csrf,body ->
            calls.add(path)
            when(path) {
                "bootstrap" -> Reply(200,json("authenticated" to true,"user" to json("id" to "self"),"csrfToken" to "local-test"),header)
                "system-banner" -> {
                    assertNull(body)
                    Reply(200,json("enabled" to true,"message" to message))
                }
                else -> {
                    assertEquals(id,cookie)
                    assertEquals("local-test",csrf)
                    assertNotNull(body)
                    Reply(200,json("sent" to true))
                }
            }
        }
        client.request("bootstrap")
        assertEquals(message,client.request("system-banner").str("message"))
        assertTrue(client.request("message",json("text" to "Demo")).optBoolean("sent"))
        assertEquals(listOf("bootstrap","system-banner","message"),calls)
        client.clear()
        assertFalse(client.hasSession())
    }

    @Test fun uncertainPhotoSendIsNotAutomaticallyRepeated() = runBlocking {
        var sends=0
        val client=MobileApi(MemoryJar()) { path,_,_,_ ->
            if(path=="bootstrap") Reply(200,json("authenticated" to true,"user" to json("id" to "self"),"csrfToken" to "local-test"),header)
            else { sends++; throw IOException("connection closed") }
        }
        client.request("bootstrap")
        val error=runCatching { client.request("locket/post-moment",json("caption" to "Demo")) }.exceptionOrNull()
        assertTrue(error is AppError && !error.expired)
        assertEquals(1,sends)
    }

    @Test fun captionPreservesUnicodeAndLimitsLength() {
        val exact="ê".repeat(199)+"🌙"
        assertEquals(exact,(exact+"thừa").takeCodePoints(200))
        assertEquals("", "".takeCodePoints(200))
    }
}
