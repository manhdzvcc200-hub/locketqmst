package app.locketqmst.mobile

import java.io.IOException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class MobileApiTest {
    private class MemoryJar:Jar {
        private var value:String?=null
        override fun current()=value
        override fun accept(value:String) { this.value=value.substringBefore(';') }
        override fun clear() { value=null }
    }

    @Test fun announcementRefreshKeepsTheSessionAndDoesNotWrite() = runBlocking {
        val jar=MemoryJar()
        val calls=mutableListOf<String>()
        val message="Thông báo nhiều dòng\n"+"Một ngày đẹp trời 🌙".repeat(8)
        val client=MobileApi(jar) { path,cookie,csrf,body ->
            calls.add(path)
            when(path) {
                "bootstrap" -> Reply(200,json("authenticated" to true,"csrfToken" to "local-test"),"luma_session=stub; Path=/; HttpOnly; Secure")
                "system-banner" -> {
                    assertNull(body)
                    Reply(200,json("enabled" to true,"message" to message))
                }
                else -> {
                    assertEquals("luma_session=stub",cookie)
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
            if(path=="bootstrap") Reply(200,json("authenticated" to true,"csrfToken" to "local-test"),"luma_session=stub; Path=/; Secure; HttpOnly")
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
