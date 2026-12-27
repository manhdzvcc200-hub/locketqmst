package app.locketqmst.mobile

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AppUpdateTest {
    @get:Rule val tmp = TemporaryFolder()
    private val digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    private fun metadata() = json("version" to "2.3.0", "build" to 5,
        "android" to json("bytes" to 3, "sha256" to digest),
        "ios" to json("bytes" to 123, "sha256" to "f".repeat(64)))

    @Test fun onlyHigherBuildOffersUpdateAndExternalUrlIsIgnored() {
        val update = androidRelease(metadata().put("url", "https://example.invalid/a.apk"))
        assertTrue(update.newerThan(4))
        assertFalse(update.newerThan(5))
        assertFalse(update.newerThan(6))
        assertEquals("LocketQMST-2.3.0.apk", update.filename)
        assertEquals(3L, update.bytes)
        assertEquals(digest, update.sha256)
    }

    @Test fun badPathsTypesAndOversizedPayloadsAreRejected() {
        for (version in listOf("", "../2.3.0", "2.3", "2.3.0?file", "2.03.0", "https://example.invalid/")) {
            assertTrue(runCatching { androidRelease(metadata().put("version", version)) }.isFailure)
        }
        for (build in listOf(0, -1, 5.5, "5", Int.MAX_VALUE.toLong()+1L, true)) {
            assertTrue(runCatching { androidRelease(metadata().put("build", build)) }.isFailure)
        }
        for (bytes in listOf(-1, 0, "3", 3.25, 64 * 1024 * 1024 + 1)) {
            val data = metadata().apply { getJSONObject("android").put("bytes", bytes) }
            assertTrue(runCatching { androidRelease(data) }.isFailure)
        }
        for (sha in listOf("", digest.drop(1), digest.uppercase(), "g".repeat(64))) {
            val data = metadata().apply { getJSONObject("android").put("sha256", sha) }
            assertTrue(runCatching { androidRelease(data) }.isFailure)
        }
        val onlyIos = metadata().apply { remove("android") }
        assertTrue(runCatching { androidRelease(onlyIos) }.isFailure)
    }

    @Test fun cacheReuseRequiresExactSizeAndSha256() {
        val update = androidRelease(metadata())
        val file = tmp.newFile(update.filename)
        file.writeText("abc")
        assertTrue(update.matches(file))
        file.writeText("abd")
        assertFalse(update.matches(file))
        file.writeText("ab")
        assertFalse(update.matches(file))
        file.writeText("abcd")
        assertFalse(update.matches(file))
        file.delete()
        assertFalse(update.matches(file))
    }
}
