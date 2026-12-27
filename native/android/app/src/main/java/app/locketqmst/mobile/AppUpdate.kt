package app.locketqmst.mobile

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import okhttp3.CookieJar
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.io.Serializable
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

private const val MAX_APK_BYTES = 64L * 1024 * 1024
private const val MAX_METADATA_BYTES = 16L * 1024
private val versionPattern = Regex("(0|[1-9][0-9]{0,5})(\\.(0|[1-9][0-9]{0,5})){2}")
private val hashPattern = Regex("[0-9a-f]{64}")

internal data class AndroidRelease(val version: String, val build: Int, val bytes: Long, val sha256: String) : Serializable {
    val filename get() = "LocketQMST-$version.apk"
    fun newerThan(installed: Int) = build > installed
    fun matches(file: File): Boolean {
        if (!file.isFile || file.length() != bytes) return false
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(64 * 1024)
        file.inputStream().use { input ->
            while (true) {
                val count = input.read(buffer)
                if (count == -1) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') } == sha256
    }
}

internal fun androidRelease(raw: JSONObject): AndroidRelease {
    fun number(value: Any?): Long = when (value) {
        is Int -> value.toLong()
        is Long -> value
        else -> throw IllegalArgumentException()
    }
    val version = raw.str("version")
    val build = number(raw.opt("build"))
    val android = raw.getJSONObject("android")
    val bytes = number(android.opt("bytes"))
    val sha = android.str("sha256")
    require(version.matches(versionPattern) && build in 1L..Int.MAX_VALUE.toLong())
    require(bytes in 1L..MAX_APK_BYTES && sha.matches(hashPattern))
    return AndroidRelease(version, build.toInt(), bytes, sha)
}

// Completely separate from authenticated API calls. No credentials, redirects
// or manifest-provided URLs are accepted by this client.
private val distribution by lazy {
    OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(10, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS).build()
}

private suspend fun download(name: String, destination: OutputStream, limit: Long, progress: suspend (Int) -> Unit = {}) {
    val request = Request.Builder().url("$ORIGIN/downloads/$name")
        .header("Cache-Control", "no-cache").header("Accept-Encoding", "identity").build()
    val call = distribution.newCall(request)
    val metadata = name == "latest.json"
    call.timeout().timeout(if (metadata) 15L else 180L, TimeUnit.SECONDS)
    call.execute().use { response ->
        val body = response.body
        check(response.code == 200 && body != null)
        val length = body.contentLength()
        check(length == -1L || (if (metadata) length in 1L..limit else length == limit))
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        var percent = -1
        body.byteStream().use { input ->
            while (true) {
                currentCoroutineContext().ensureActive()
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                check(total <= limit)
                destination.write(buffer, 0, read)
                val next = (100 * total / limit).toInt()
                if (next != percent) { progress(next); percent = next }
            }
        }
        check(total > 0 && (metadata || total == limit))
    }
}

internal suspend fun latestAndroidRelease(): AndroidRelease {
    val bytes = ByteArrayOutputStream()
    download("latest.json", bytes, MAX_METADATA_BYTES)
    return androidRelease(JSONObject(bytes.toString("UTF-8")))
}

@Suppress("DEPRECATION")
private fun packageMatches(context: Context, file: File, release: AndroidRelease): Boolean {
    fun PackageInfo.signers() = (if (Build.VERSION.SDK_INT >= 28) signingInfo?.apkContentsSigners else signatures)?.toSet().orEmpty()
    fun PackageInfo.buildNumber() = if (Build.VERSION.SDK_INT >= 28) longVersionCode else versionCode.toLong()
    val pm = context.packageManager
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val installed = pm.getPackageInfo(context.packageName, flags)
    val apk = pm.getPackageArchiveInfo(file.absolutePath, flags) ?: return false
    val expected = installed.signers()
    return apk.packageName == context.packageName && apk.versionName == release.version &&
        apk.buildNumber() == release.build.toLong() && apk.buildNumber() > installed.buildNumber() &&
        expected.isNotEmpty() && apk.signers() == expected
}

// Called again after the user returns from the Android source permission screen.
internal suspend fun verifiedUpdate(context: Context, release: AndroidRelease, progress: suspend (Int) -> Unit): File {
    require(release.newerThan(BuildConfig.VERSION_CODE))
    val dir = File(context.cacheDir, "app_updates").apply { mkdirs() }
    val file = File(dir, release.filename)
    if (!release.matches(file)) {
        val pending = File.createTempFile("download-", ".part", dir)
        try {
            pending.outputStream().use { output -> download(release.filename, output, release.bytes, progress) }
            currentCoroutineContext().ensureActive()
            if (!release.matches(pending)) throw AppError("Tệp tải về không khớp với bản cập nhật. Hãy thử lại.")
            Files.move(pending.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } finally { pending.delete() }
    }
    if (!packageMatches(context, file, release)) {
        file.delete()
        throw AppError("Tên ứng dụng, phiên bản hoặc chữ ký không khớp. Android sẽ không cài tệp này.")
    }
    return file
}

@Suppress("DEPRECATION")
internal fun installerRequest(context: Context, file: File): Intent {
    val uri = FileProvider.getUriForFile(context, context.packageName + ".photos", file)
    val intent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        clipData = ClipData.newRawUri("LocketQMST", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    val system = context.packageManager.queryIntentActivities(intent,
        PackageManager.MATCH_DEFAULT_ONLY or PackageManager.MATCH_SYSTEM_ONLY).firstOrNull()?.activityInfo
        ?: throw AppError("Không tìm thấy trình cài đặt hệ thống trên máy này.")
    return intent.setClassName(system.packageName, system.name)
}
