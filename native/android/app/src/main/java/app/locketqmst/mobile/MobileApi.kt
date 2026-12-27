package app.locketqmst.mobile

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID

internal const val ORIGIN = "https://locketqmst.vercel.app"
internal const val OWNER_BOOTSTRAP = "bootstrap?history=mine"
internal class AppError(override val message: String, val expired: Boolean = false) : Exception(message)
internal fun JSONObject.str(key: String): String = opt(key) as? String ?: ""
internal fun JSONObject.obj(key: String) = optJSONObject(key) ?: JSONObject()
internal fun JSONObject.rows(key: String): List<JSONObject> {
    val array = optJSONArray(key) ?: return emptyList()
    return (0 until array.length()).mapNotNull { array.optJSONObject(it) }
}
internal fun json(vararg fields: Pair<String, Any?>) = JSONObject().apply { fields.forEach { (k,v) -> if (v != null) put(k,v) } }
internal fun https(raw: String): String? = runCatching { URI(raw).takeIf { it.scheme == "https" && it.host != null && it.userInfo == null }?.toString() }.getOrNull()
internal fun encode(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")
internal fun relative(raw: String, now: Instant = Instant.now()): String {
    val date = runCatching { Instant.parse(raw) }.getOrNull() ?: return ""
    val diff = (now.epochSecond-date.epochSecond).coerceAtLeast(0)
    return when {
        diff < 60 -> "Vừa xong"
        diff < 3600 -> "${diff/60} phút trước"
        diff < 86400 -> "${diff/3600} giờ trước"
        else -> DateTimeFormatter.ofPattern("dd/MM/yyyy").withZone(ZoneId.systemDefault()).format(date)
    }
}
internal data class Person(val id: String, val name: String, val username: String = "", val avatar: String = "", val localAvatar: Int = 0) {
    constructor(o: JSONObject) : this(o.str("id").ifEmpty { o.str("uid") }, o.str("name").ifEmpty { o.str("displayName") }.ifEmpty { o.str("username") }.ifEmpty { "Bạn Locket" }, o.str("username"), o.str("avatar").ifEmpty { o.str("avatarUrl") })
    val initials get() = name.split(' ').takeLast(2).joinToString("") { it.take(1) }.uppercase()
}
internal data class Moment(val id: String, val author: Person, val caption: String, val date: String, val image: String = "", val video: String = "", val art: Int = 0) {
    constructor(o: JSONObject) : this(o.str("id"), Person(o.str("userId"),o.str("userName").ifBlank { "Bạn Locket" }, avatar=o.str("avatar")),o.str("caption"),o.str("createdAt"),o.str("imageUrl"),o.str("videoUrl"))
}
internal data class PhotoPage(val items: List<Moment> = emptyList(), val cursor: String? = null, val loaded: Boolean = false) {
    // Older servers return mixed history with a different cursor. Only seed
    // the album from a complete, explicitly owner-scoped first page.
    fun bootstrapHistory(raw: JSONObject, owner: String, inFlight: Boolean): PhotoPage? {
        if (loaded || inFlight || owner.isBlank() || raw.str("ownerId") != owner ||
            !raw.isNull("error") || !raw.isNull("warning")) return null
        val rows = raw.optJSONArray("moments") ?: return null
        val more = raw.opt("hasMore") as? Boolean ?: return null
        val next = raw.str("cursor")
        if (rows.length() > 30 || (more && (rows.length() == 0 || next.isEmpty() || next.length > 4096 ||
                next.any { it.isWhitespace() || it.isISOControl() })) ||
            (!more && !raw.isNull("cursor"))) return null
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: return null
            if (row.str("userId") != owner || row.str("id").isBlank()) return null
        }
        return applyResponse(raw, authorID = owner)
    }
    fun applyResponse(raw: JSONObject, more: Boolean = false, authorID: String? = null): PhotoPage {
        if (raw.optJSONArray("moments") == null) throw AppError("Chưa đọc được danh sách ảnh. Hãy thử lại.")
        val next = raw.str("cursor").takeIf { raw.optBoolean("hasMore") && it.isNotEmpty() && (!more || it != cursor) }
        val base = if (more) items else emptyList()
        val result = (base + raw.rows("moments").map(::Moment))
            .filter { it.id.isNotBlank() && (authorID == null || it.author.id == authorID) }
            .distinctBy { it.id }
        return PhotoPage(result,next,true)
    }
}
internal data class Conversation(val id: String, val peer: String, val last: String, val date: String, val unread: Int = 0, val group: Boolean = false) {
    constructor(o: JSONObject) : this(o.str("id").ifBlank { o.str("conversationId") },o.str("peerId"),o.str("lastMessage"),o.str("updatedAt"),o.optInt("unreadCount"),o.optBoolean("isGroup"))
}
internal data class ChatLine(val id: String, val text: String, val me: Boolean, val sender:String="") {
    constructor(o: JSONObject, sent: Boolean = false) : this(o.str("id").ifBlank { UUID.randomUUID().toString() },o.str("text"),sent || o.optBoolean("isMe"),o.str("senderId"))
}
internal data class ChatRoute(val person: Person, val id: String? = null, val reply: Moment? = null)
internal class Reply(val code: Int, val body: JSONObject, val setCookie: String? = null)
// A fixed-origin transport keeps authenticated requests independent from the
// public image loader. Redirects are never followed with the first-party cookie.
internal fun execute(endpoint: String, cookie: String?, csrf: String?, payload: JSONObject?): Reply {
    val conn = URL("$ORIGIN/api/$endpoint").openConnection() as HttpURLConnection
    try {
        conn.instanceFollowRedirects = false; conn.useCaches = false
        conn.connectTimeout = 15_000; conn.readTimeout = 35_000
        conn.setRequestProperty("Accept","application/json")
        if (cookie != null) conn.setRequestProperty("Cookie",cookie)
        if (payload != null) {
            val bytes = payload.toString().toByteArray(Charsets.UTF_8)
            conn.requestMethod = "POST"; conn.doOutput = true
            conn.setFixedLengthStreamingMode(bytes.size)
            conn.setRequestProperty("Origin",ORIGIN); conn.setRequestProperty("X-CSRF-Token",csrf)
            conn.setRequestProperty("Content-Type","application/json")
            conn.outputStream.use { it.write(bytes) }
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val response = stream?.use { input ->
            val buffer = java.io.ByteArrayOutputStream(); val buf = ByteArray(8192)
            while (true) {
                val n = input.read(buf); if (n == -1) break
                if (buffer.size()+n > 8*1024*1024) throw AppError("Phản hồi quá lớn. Thử lại sau nhé.")
                buffer.write(buf,0,n)
            }
            buffer.toString("UTF-8")
        }
        val body = runCatching { JSONObject(response.orEmpty()) }.getOrNull() ?: throw AppError("Máy chủ chưa trả về dữ liệu hợp lệ. Vui lòng thử lại.")
        val session = conn.headerFields.entries.firstOrNull { it.key.equals("set-cookie",true) }?.value?.firstOrNull { it.startsWith("luma_session=") }
        return Reply(code,body,session)
    } finally { conn.disconnect() }
}
internal class MobileApi(private val jar: Jar, private val now: () -> Long = System::currentTimeMillis,
                        private val transport: (String,String?,String?,JSONObject?) -> Reply = ::execute) {
    private class Access(val ticket: Int, val cookie: SessionCookie, val csrf: String?, val authenticated: Boolean)
    private val requests = Mutex()
    private val storage = Mutex()
    private val epoch = AtomicInteger()
    @Volatile private var active: Access? = null
    fun invalidate() { epoch.incrementAndGet(); active = null }
    private fun checkTicket(ticket: Int) { if (ticket != epoch.get()) throw CancellationException() }
    private fun expired() = AppError("Phiên đã hết hạn. Hãy đăng nhập lại.", true)

    private fun saved(): SessionCookie? {
        val previous = jar.current() ?: return null
        if (!previous.expired(now())) return previous
        jar.clear()
        return null
    }
    suspend fun hasSession() = withContext(Dispatchers.IO) { storage.withLock { saved() != null } }
    fun frameCookie(): String? = active?.takeIf {
        it.ticket == epoch.get() && it.authenticated && !it.cookie.expired(now())
    }?.cookie?.value

    // Clear locally without waiting behind a slow request. The returned operation
    // can revoke only the discarded session and cannot populate the new jar.
    suspend fun clear(): suspend () -> Boolean {
        invalidate()
        val previous = withContext(NonCancellable + Dispatchers.IO) {
            storage.withLock {
                val cookie = runCatching { saved() }.getOrNull()
                jar.clear()
                cookie
            }
        }
        return {
            withContext(Dispatchers.IO) {
                if (previous == null || previous.expired(now())) return@withContext true
                try {
                    val status = transport("session", previous.value, null, null)
                    val token = status.body.str("csrfToken")
                    if (status.code == 200 && status.body.opt("authenticated") == false) true
                    else if (status.code != 200 || status.body.opt("authenticated") != true || token.isBlank()) false
                    else {
                        val result = transport("logout", previous.value, token, JSONObject())
                        result.code == 200 && result.body.opt("authenticated") == false
                    }
                } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
            }
        }
    }

    private suspend fun revoke(ticket: Int, message: String): Nothing {
        storage.withLock {
            checkTicket(ticket)
            invalidate()
            jar.clear()
        }
        throw AppError(message, true)
    }

    private suspend fun exchange(ticket: Int, endpoint: String, previous: Access?, body: JSONObject?): Reply {
        checkTicket(ticket)
        val result = try { transport(endpoint,previous?.cookie?.value,previous?.csrf,body) } catch (_: IOException) {
            checkTicket(ticket)
            throw AppError(if (body != null && endpoint != "login") "Chưa có xác nhận. Kiểm tra trước khi gửi lại nhé." else "Chưa kết nối được. Kiểm tra mạng rồi thử lại nhé.")
        }
        currentCoroutineContext().ensureActive()
        checkTicket(ticket)
        return result
    }

    private suspend fun accept(ticket: Int, access: Access) {
        storage.withLock {
            checkTicket(ticket)
            if (access.authenticated) jar.save(access.cookie)
            checkTicket(ticket)
            active = access
        }
    }

    private suspend fun sessionResponse(ticket: Int, path: String, incoming: Access?, result: Reply) {
        val detail = result.body.obj("error")
        if (result.code == 403 && detail.str("code") == "ACCOUNT_BLOCKED" && path != "login")
            revoke(ticket, detail.str("message").ifBlank { "Tài khoản đã bị khóa truy cập." })
        val retry = AppError("Chưa xác nhận được phiên đăng nhập. Hãy thử lại.")
        if (result.code != 200) throw retry
        val authenticated = result.body.opt("authenticated") as? Boolean ?: throw retry
        val token = result.body.str("csrfToken").takeIf { it.isNotBlank() } ?: throw retry
        if (!authenticated && incoming?.authenticated == true) {
            if (path == "session") revoke(ticket, expired().message)
            // A guest bootstrap can be caused by an upstream failure. Probe
            // with the original credential, ignoring the guest Set-Cookie.
            if (path == "bootstrap") verify(ticket, incoming)
            throw retry
        }
        if (authenticated && Person(result.body.obj("user")).id.isBlank()) throw retry
        val cookie = sessionCookie(result.setCookie, now()) ?: incoming?.cookie?.takeIf {
            result.setCookie == null && path != "login" && incoming.authenticated == authenticated &&
                it.expiresAt != null && !it.expired(now())
        } ?: throw retry
        if (path == "login" && (!authenticated || cookie.value == incoming?.cookie?.value)) throw retry
        accept(ticket, Access(ticket, cookie, token, authenticated))
    }

    private suspend fun verify(ticket: Int, incoming: Access) {
        sessionResponse(ticket, "session", incoming, exchange(ticket, "session", incoming, null))
    }

    suspend fun request(endpoint: String, body: JSONObject? = null): JSONObject {
        val ticket = epoch.get()
        return withContext(Dispatchers.IO) {
            requests.withLock {
                checkTicket(ticket)
                val path = endpoint.substringBefore('?')
                require(path.matches(Regex("[a-z-]+(/[a-z0-9A-Z_-]+)*")))
                val previous = active?.takeIf { it.ticket == ticket }
                    ?: storage.withLock { saved()?.let { Access(ticket, it, null, true) } }
                if (previous?.cookie?.expired(now()) == true) {
                    if (previous.authenticated) revoke(ticket, expired().message)
                    active = null
                }
                val incoming = previous?.takeUnless { it.cookie.expired(now()) }
                if (body != null && incoming?.csrf == null) throw AppError("Chưa xác nhận được phiên. Hãy thử lại.")
                val result = exchange(ticket, endpoint, incoming, body)
                if (result.code !in 200..299) {
                    val detail = result.body.obj("error")
                    val reason = detail.str("code")
                    val message = detail.str("message").ifBlank { "Chưa thể thực hiện. Hãy thử lại." }
                    if (incoming?.authenticated == true && path != "login") {
                        if (result.code == 403 && reason == "ACCOUNT_BLOCKED") revoke(ticket, message)
                        if (path != "session" && (result.code == 401 || reason in setOf("AUTH_REQUIRED","CSRF_REJECTED","AUTH_EXPIRED"))) {
                            // Refresh CSRF, but never replay a possibly completed write.
                            verify(ticket, incoming)
                            throw AppError("Chưa thể thực hiện. Hãy kiểm tra rồi thử lại.")
                        }
                    }
                    throw AppError(message)
                }
                if (path in setOf("bootstrap", "session", "login")) {
                    sessionResponse(ticket, path, incoming, result)
                } else if (incoming?.authenticated == true && incoming.csrf != null && result.body.opt("authenticated") != false) {
                    // A normal API response can extend the same session, never replace it.
                    sessionCookie(result.setCookie, now())?.takeIf { it.value == incoming.cookie.value }?.let {
                        accept(ticket, Access(ticket, it, incoming.csrf, true))
                    }
                }
                checkTicket(ticket)
                result.body
            }
        }
    }
}
