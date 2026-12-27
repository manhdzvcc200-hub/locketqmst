package app.locketqmst.mobile

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

internal class VideoDraft(val file: File, val thumbnail: ByteArray, val seconds: Double)

private val storageUrl = Regex("""https://(?:firebasestorage|storage)\.googleapis\.com(?::443)?/[^\s\\#]+""", RegexOption.IGNORE_CASE)
private val personID = Regex("[A-Za-z0-9_-]{1,128}")
private val assetID = Regex("[a-f0-9]{20}")
private val binary = "application/octet-stream".toMediaType()
private val uploadClient by lazy {
    OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES).retryOnConnectionFailure(false)
        .followRedirects(false).followSslRedirects(false).connectTimeout(15,TimeUnit.SECONDS)
        .writeTimeout(90,TimeUnit.SECONDS).callTimeout(5,TimeUnit.MINUTES).build()
}

private fun uploadDestination(value: String): HttpUrl = value.takeIf { storageUrl.matches(it) }
    ?.toHttpUrlOrNull() ?: throw AppError("Địa chỉ tải video không hợp lệ.")

private suspend fun uploadVideoAsset(url: HttpUrl, content: RequestBody) = withContext(Dispatchers.IO) {
    val job = coroutineContext
    val onePass = object : RequestBody() {
        override fun isOneShot() = true
        override fun contentType() = content.contentType()
        override fun contentLength() = content.contentLength()
        override fun writeTo(sink: BufferedSink) { job.ensureActive(); content.writeTo(sink) }
    }
    val request = Request.Builder().url(url).post(onePass)
        .header("X-Goog-Upload-Protocol", "resumable")
        .header("X-Goog-Upload-Command", "upload, finalize")
        .header("X-Goog-Upload-Offset", "0").build()
    try {
        uploadClient.newCall(request).execute().use { response ->
            val status = response.header("X-Goog-Upload-Status")
            if (!response.isSuccessful || (status != null && status != "final"))
                throw AppError("Locket chưa xác nhận tải xong tệp. Video chưa được đăng.")
        }
    } catch (_: IOException) {
        // The temporary upload URLs must never be included in errors or logs.
        throw AppError("Không tải được tệp lên Locket. Kiểm tra kết nối mạng.")
    }
}

internal suspend fun postNativeVideo(
    draft: VideoDraft, caption: String, recipients: List<String>,
    send: suspend (String, JSONObject) -> JSONObject,
    upload: suspend (HttpUrl, RequestBody) -> Unit = ::uploadVideoAsset
) {
    val size = draft.file.length()
    if (size <= 0L || draft.thumbnail.size !in 1..300_000 || !draft.seconds.isFinite() ||
        draft.seconds <= 0.0 || draft.seconds > 30.0) throw AppError("Chọn video MP4 dài tối đa 30 giây.")
    if (caption.codePointCount(0,caption.length) > 200) throw AppError("Chú thích tối đa 200 ký tự.")
    if (recipients.size !in 1..100 || recipients.any { !personID.matches(it) })
        throw AppError("Chọn từ 1 đến 100 người bạn để gửi video.")
    val metadata = json("videoBytes" to size, "thumbnailBytes" to draft.thumbnail.size,
        "duration" to draft.seconds, "caption" to caption, "recipients" to JSONArray(recipients))
    val start = send("video/start", metadata)
    val id = start.str("assetId")
    if (!assetID.matches(id)) throw AppError("Chưa xác nhận được phiên tải video.")
    val video = uploadDestination(start.str("videoUploadUrl"))
    val thumbnail = uploadDestination(start.str("thumbnailUploadUrl"))
    if (video == thumbnail) throw AppError("Locket chưa cấp đủ địa chỉ tải tệp.")
    upload(thumbnail, draft.thumbnail.toRequestBody(binary))
    upload(video, draft.file.asRequestBody(binary))
    val result = send("video/publish", JSONObject(metadata.toString()).put("assetId", id))
    if (result.opt("published") != true || result.str("id").isBlank())
        throw AppError("Chưa xác nhận đăng video. Hãy kiểm tra Locket trước khi gửi lại.")
}
