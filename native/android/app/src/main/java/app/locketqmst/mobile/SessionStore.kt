package app.locketqmst.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.webkit.CookieManager
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val MAX_AGE = 30L * 24 * 60 * 60
private val cookiePattern = Regex("luma_session=[a-f0-9]{64}")

// A missing deadline denotes a legacy candidate. Only the server can promote it.
internal class SessionCookie(val value: String, val expiresAt: Long?) {
    fun expired(now: Long) = expiresAt != null && now >= expiresAt
}

internal fun sessionCookie(header: String?, now: Long): SessionCookie? {
    val fields = header?.split(';')?.map { it.trim() } ?: return null
    val value = fields.first().takeIf(cookiePattern::matches) ?: return null
    val attributes = fields.drop(1).map { it.lowercase() }
    val names = attributes.map { it.substringBefore('=').trim() }
    if (names.distinct().size != names.size || "domain" in names ||
        !attributes.containsAll(listOf("secure", "httponly", "path=/", "samesite=strict"))) return null
    val age = attributes.singleOrNull { it.startsWith("max-age=") }
        ?.substringAfter('=')?.toLongOrNull()?.takeIf { it > 0 } ?: return null
    return SessionCookie(value, now + age.coerceAtMost(MAX_AGE) * 1000)
}

internal interface Jar {
    fun current(): SessionCookie?
    fun save(cookie: SessionCookie)
    fun clear()
}

// The only durable fields are the server's cookie and its absolute expiration.
// A zero-length file remembers logout even when the legacy provider is absent.
internal class EncryptedJar(
    private val file: File,
    private val key: () -> SecretKey,
    private val legacy: () -> String? = { null },
    private val forgetLegacy: () -> Unit = {}
) : Jar {
    private val aad = "$ORIGIN/luma_session/v1".toByteArray()

    override fun current(): SessionCookie? {
        if (!file.exists()) {
            val old = legacy()?.split(';')?.map { it.trim() }?.singleOrNull(cookiePattern::matches)
            if (old != null) return SessionCookie(old, null)
            replace(byteArrayOf())
            return null
        }
        val bytes = file.readBytes()
        if (bytes.isEmpty()) return null
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        if (bytes.size < 12 + 16 + 8) return corrupt()
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
        cipher.updateAAD(aad)
        val content = try { cipher.doFinal(bytes, 12, bytes.size - 12) }
            catch (_: AEADBadTagException) { return corrupt() }
        val expires = ByteBuffer.wrap(content).long
        val value = String(content, 8, content.size - 8, Charsets.UTF_8)
        if (!cookiePattern.matches(value)) return corrupt()
        return SessionCookie(value, expires)
    }

    private fun corrupt(): SessionCookie? {
        clear()
        return null
    }

    override fun save(cookie: SessionCookie) {
        require(cookiePattern.matches(cookie.value))
        val plaintext = ByteBuffer.allocate(8 + cookie.value.length)
            .putLong(requireNotNull(cookie.expiresAt)).put(cookie.value.toByteArray()).array()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(aad)
        check(cipher.iv.size == 12)
        replace(cipher.iv + cipher.doFinal(plaintext))
    }

    override fun clear() = replace(byteArrayOf())

    private fun replace(bytes: ByteArray) {
        val migrating = !file.exists()
        val pending = File(file.parentFile, file.name + ".tmp")
        try {
            FileOutputStream(pending).use { out -> out.write(bytes); out.fd.sync() }
            Files.move(pending.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } finally { pending.delete() }
        if (migrating) forgetLegacy()
    }
}

internal fun androidSessionJar(context: Context): Jar {
    val alias = "app.locketqmst.mobile.session.v1"
    val key by lazy {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        store.getKey(alias, null) as? SecretKey ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setKeySize(256)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }
    return EncryptedJar(File(context.noBackupFilesDir, "session.v1"), { key }, legacy = {
        runCatching { CookieManager.getInstance().getCookie("$ORIGIN/") }.getOrNull()
    }, forgetLegacy = {
        runCatching {
            val old = CookieManager.getInstance()
            old.setCookie("$ORIGIN/", "luma_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0")
            old.flush()
        }
    })
}
