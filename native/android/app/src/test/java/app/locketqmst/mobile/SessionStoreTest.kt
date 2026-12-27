package app.locketqmst.mobile

import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.crypto.KeyGenerator
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class SessionStoreTest {
    @get:Rule val tmp = TemporaryFolder()
    private val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    private val file get() = File(tmp.root, "session.v1")
    private val account = "luma_session=" + "a".repeat(64)
    private val guest = "luma_session=" + "b".repeat(64)
    private fun header(id: String, seconds: Int = 2592000) =
        "$id; HttpOnly; SameSite=Strict; Path=/; Max-Age=$seconds; Secure"
    private fun jar() = EncryptedJar(file, { key })
    private fun signed(token: String = "renewed", seconds: Int = 2592000) = Reply(200,
        json("authenticated" to true, "user" to json("id" to "self"), "csrfToken" to token), header(account, seconds))
    private fun anonymous() = Reply(200, json("authenticated" to false, "csrfToken" to "guest"), header(guest, 300))
    private fun seed() = jar().save(SessionCookie(account, Long.MAX_VALUE))

    @Test fun onlyVerifiedLoginPersistsAndRelaunchRefreshesCsrf() = runBlocking {
        val first = MobileApi(jar()) { path, cookie, token, _ ->
            when (path) {
                "session" -> { assertNull(cookie); anonymous() }
                "login" -> { assertEquals(guest, cookie); assertEquals("guest", token); signed("initial") }
                else -> error("Unexpected request")
            }
        }
        first.request("session")
        assertFalse(first.hasSession())
        assertNull(first.frameCookie())
        first.request("login", json("identifier" to "fixture"))
        assertEquals(account, first.frameCookie())
        assertTrue(file.length() > 0)
        assertFalse(file.readText().contains(account))
        val second = MobileApi(jar()) { path, cookie, token, _ ->
            assertEquals(account, cookie)
            when (path) {
                OWNER_BOOTSTRAP -> { assertNull(token); signed() }
                "message" -> { assertEquals("renewed", token); Reply(200, json("ok" to true)) }
                else -> error("Unexpected request")
            }
        }
        assertTrue(second.hasSession())
        assertNull(second.frameCookie())
        second.request(OWNER_BOOTSTRAP)
        assertEquals(account, second.frameCookie())
        assertTrue(second.request("message", json()).optBoolean("ok"))
    }

    @Test fun offlineRelaunchAndUnconfirmedGuestDoNotOverwriteVerifiedSession() = runBlocking {
        seed()
        var count = 0
        val api = MobileApi(jar()) { path, cookie, _, _ ->
            assertEquals(account, cookie)
            when (++count) {
                1 -> throw IOException()
                2 -> Reply(503, json(), header(guest))
                3 -> anonymous()
                4 -> { assertEquals("session", path); throw IOException() }
                5 -> anonymous()
                6 -> { assertEquals("session", path); signed() }
                7 -> signed()
                else -> Reply(200, json(), header(guest))
            }
        }
        repeat(4) {
            val error = runCatching { api.request(OWNER_BOOTSTRAP) }.exceptionOrNull()
            assertTrue(error is AppError && !error.expired)
            assertEquals(account, jar().current()?.value)
        }
        assertTrue(api.request(OWNER_BOOTSTRAP).optBoolean("authenticated"))
        api.request("system-banner")
        assertEquals(account, jar().current()?.value)
    }

    @Test fun temporaryUnauthorizedAndCsrfRejectionsNeverReplayWrites() = runBlocking {
        seed()
        var sends = 0
        val api = MobileApi(jar()) { path, cookie, token, _ ->
            assertEquals(account, cookie)
            when (path) {
                OWNER_BOOTSTRAP -> signed("initial")
                "session" -> signed("fresh$sends")
                else -> when (++sends) {
                    1 -> Reply(401, json(), header(guest))
                    2 -> { assertEquals("fresh1", token); Reply(403, json("error" to json("code" to "CSRF_REJECTED")), header(guest)) }
                    else -> { assertEquals("fresh2", token); Reply(200, json("sent" to true)) }
                }
            }
        }
        api.request(OWNER_BOOTSTRAP)
        repeat(2) {
            val error = runCatching { api.request("message", json()) }.exceptionOrNull()
            assertTrue(error is AppError && !error.expired)
            assertEquals(it + 1, sends)
            assertEquals(account, jar().current()?.value)
        }
        assertTrue(api.request("message", json()).optBoolean("sent"))
    }

    @Test fun confirmedRevocationOrAccountBlockClearsStoredLogin() = runBlocking {
        for (blocked in listOf(false, true)) {
            seed()
            val api = MobileApi(jar()) { path, cookie, _, _ ->
                assertEquals(account, cookie)
                if (blocked) Reply(403, json("error" to json("code" to "ACCOUNT_BLOCKED")))
                else if (path == "session") anonymous() else Reply(401, json(), header(guest))
            }
            val error = runCatching { api.request(OWNER_BOOTSTRAP) }.exceptionOrNull()
            assertTrue(error is AppError && error.expired)
            assertNull(jar().current())
            assertNull(api.frameCookie())
        }
    }

    @Test fun loginSurvivesOnlyUntilItsLastVerifiedSlidingDeadline() = runBlocking {
        var clock = 1000L
        val api = MobileApi(jar(), { clock }) { path, _, _, _ ->
            if (path == OWNER_BOOTSTRAP) signed(seconds=5) else Reply(200, json(), header(account, 5))
        }
        api.request(OWNER_BOOTSTRAP)
        clock = 5900
        api.request("friends")
        clock = 6000
        assertTrue(api.hasSession())
        clock = 10900
        assertNull(api.frameCookie())
        assertFalse(api.hasSession())
        assertNull(jar().current())
    }

    @Test fun logoutClearsBeforeNetworkAndLateResponseCannotRestoreIt() = runBlocking {
        seed()
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val api = MobileApi(jar()) { path, _, _, _ ->
            if (path == "session") throw IOException()
            started.countDown()
            check(release.await(5, TimeUnit.SECONDS))
            signed()
        }
        val late = async(Dispatchers.IO) { api.request(OWNER_BOOTSTRAP) }
        assertTrue(started.await(5, TimeUnit.SECONDS))
        val revoke = try { api.clear() } finally { release.countDown() }
        assertNull(jar().current())
        assertFalse(revoke())
        assertTrue(runCatching { late.await() }.exceptionOrNull() is CancellationException)
        assertFalse(api.hasSession())
        assertNull(api.frameCookie())
    }

    @Test fun oldLoginMigratesOnlyOnceAndLogoutReplyCannotUndoNewLogin() = runBlocking {
        var forgotten = 0
        fun oldJar() = EncryptedJar(file, { key }, { "theme=dark; $account" }, { forgotten++ })
        var offline = true
        val api = MobileApi(oldJar()) { path, cookie, token, _ ->
            assertEquals(account, cookie)
            if (offline) throw IOException()
            if (path == "logout") {
                assertEquals("renewed", token)
                Reply(200, json("authenticated" to false), header(guest))
            } else signed()
        }
        assertTrue(api.hasSession())
        assertTrue(runCatching { api.request(OWNER_BOOTSTRAP) }.isFailure)
        assertFalse(file.exists())
        offline = false
        api.request(OWNER_BOOTSTRAP)
        assertEquals(1, forgotten)
        assertEquals(account, jar().current()?.value)
        val revoke = api.clear()
        assertNull(oldJar().current())
        val next = "luma_session=" + "c".repeat(64)
        jar().save(SessionCookie(next, Long.MAX_VALUE))
        assertTrue(revoke())
        assertEquals(next, oldJar().current()?.value)
    }

    @Test fun malformedOrTamperedCookieIsNeverUsed() {
        val valid = header(account)
        for (bad in listOf(valid + "; Domain=example.org", valid + "; Path=/x", valid + "; Max-Age=1",
            valid.replace("Strict", "None"), valid.replace("; Secure", ""), header(account, 0), header("luma_session=short"))) {
            assertNull(sessionCookie(bad, 0))
        }
        assertEquals(2592000000L, sessionCookie(header(account, Int.MAX_VALUE), 0)?.expiresAt)
        seed()
        val bytes = file.readBytes()
        bytes[bytes.lastIndex] = (bytes.last().toInt() xor 1).toByte()
        file.writeBytes(bytes)
        assertNull(jar().current())
    }
}
