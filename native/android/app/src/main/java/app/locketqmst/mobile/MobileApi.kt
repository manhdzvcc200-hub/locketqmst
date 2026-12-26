package app.locketqmst.mobile

import android.webkit.CookieManager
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
internal data class Reply(val code: Int, val body: JSONObject, val setCookie: String? = null)
internal interface Jar {
    fun current(): String?
    fun accept(value: String)
    fun clear()
}
internal class PlatformJar : Jar {
    private val jar by lazy { CookieManager.getInstance().apply { setAcceptCookie(true) } }
    override fun current() = jar.getCookie("$ORIGIN/")?.split(';')?.map { it.trim() }?.firstOrNull { it.startsWith("luma_session=") && it.length > 13 }
    override fun accept(value: String) {
        jar.setCookie("$ORIGIN/", value); jar.flush()
    }
    override fun clear() = accept("luma_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0")
}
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
internal class MobileApi(private val jar: Jar = PlatformJar(), private val transport: (String,String?,String?,JSONObject?) -> Reply = ::execute) {
    private val lock = Mutex()
    @Volatile private var epoch = 0
    @Volatile private var csrf: String? = null
    fun invalidate() { epoch++; csrf = null }
    suspend fun clear() = withContext(Dispatchers.IO) { lock.withLock { invalidate(); jar.clear() } }
    suspend fun hasSession() = withContext(Dispatchers.IO) { !jar.current().isNullOrEmpty() }
    suspend fun request(endpoint: String, body: JSONObject? = null): JSONObject {
        val ticket = epoch
        return withContext(Dispatchers.IO) {
            lock.withLock {
                if (ticket != epoch) throw kotlinx.coroutines.CancellationException()
                require(endpoint.substringBefore('?').matches(Regex("[a-z-]+(/[a-z0-9A-Z_-]+)*")))
                val cookie = jar.current()
                if (body != null && (cookie == null || csrf.isNullOrEmpty())) throw AppError("Phiên đã hết hạn. Hãy đăng nhập lại.", true)
                val result = try { transport(endpoint,cookie,csrf,body) } catch (_: IOException) {
                    throw AppError(if (body != null && endpoint !in listOf("login","logout")) "Chưa có xác nhận. Kiểm tra trước khi gửi lại nhé." else "Chưa kết nối được. Kiểm tra mạng rồi thử lại nhé.")
                }
                currentCoroutineContext().ensureActive()
                if (ticket != epoch) throw kotlinx.coroutines.CancellationException()
                if (result.code !in 200..299) {
                    val detail = result.body.obj("error")
                    val expired = endpoint != "login" && (result.code == 401 || detail.str("code") in setOf("ACCOUNT_BLOCKED","AUTH_REQUIRED","CSRF_REJECTED","AUTH_EXPIRED"))
                    throw AppError(detail.str("message").ifEmpty { "Chưa thể thực hiện. Hãy thử lại." },expired)
                }
                result.setCookie?.let { value ->
                    val parts = value.split(';').map { it.trim().lowercase() }
                    if (parts.first().startsWith("luma_session=") && parts.containsAll(listOf("secure","httponly","path=/")) && parts.none { it.startsWith("domain=") }) jar.accept(value)
                }
                if (endpoint.substringBefore('?') in setOf("bootstrap","session","login")) {
                    csrf = result.body.str("csrfToken").takeIf { it.isNotEmpty() && result.body.opt("authenticated") is Boolean } ?: throw AppError("Chưa xác nhận được phiên đăng nhập.")
                }
                result.body
            }
        }
    }
}
