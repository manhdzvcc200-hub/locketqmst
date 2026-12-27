package app.locketqmst.mobile

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DirectVideoTest {
    @get:Rule val temp = TemporaryFolder()
    private fun draft(duration:Double=30.0, size:Int=3) = VideoDraft(
        temp.newFile().apply { writeBytes(ByteArray(12)) }, ByteArray(size),duration)
    private val id = "0123456789abcdef0123"
    private val clip = "https://firebasestorage.googleapis.com/clip"
    private val cover = "https://storage.googleapis.com:443/cover"
    private fun start(video:String=clip, thumb:String=cover) = json(
        "assetId" to id, "videoUploadUrl" to video, "thumbnailUploadUrl" to thumb)

    @Test fun coverThenOriginalThenPublishWithIdenticalMetadata() = runBlocking {
        val steps = mutableListOf<String>()
        var sent = JSONObject()
        postNativeVideo(draft(),"Gửi 🌻",listOf("a-b", "c"), send={path,body->
            steps += path
            if(path == "video/start") {
                assertFalse(body.has("assetId")); assertEquals(30.0,body.getDouble("duration"),0.0)
                assertEquals(12L,body.getLong("videoBytes")); assertEquals(3,body.getInt("thumbnailBytes"))
                assertEquals("Gửi 🌻",body.getString("caption")); assertEquals("a-b",body.getJSONArray("recipients").getString(0))
                sent = body
                start()
            } else {
                assertEquals(id, body.remove("assetId"))
                assertEquals(sent.keys().asSequence().toSet(), body.keys().asSequence().toSet())
                assertEquals(sent.getLong("videoBytes"), body.getLong("videoBytes"))
                assertEquals(sent.getInt("thumbnailBytes"), body.getInt("thumbnailBytes"))
                assertEquals(sent.getDouble("duration"), body.getDouble("duration"), 0.0)
                assertEquals(sent.getString("caption"), body.getString("caption"))
                assertEquals(sent.getJSONArray("recipients").toString(), body.getJSONArray("recipients").toString())
                json("published" to true, "id" to "result")
            }
        }, upload={url,body->
            steps += url.encodedPath
            assertEquals("application/octet-stream",body.contentType().toString())
            assertEquals(if(url.encodedPath=="/cover") 3L else 12L,body.contentLength())
        })
        assertEquals(listOf("video/start","/cover","/clip","video/publish"),steps)
    }

    @Test fun invalidDestinationsAreRejectedBeforeUploadingEitherAsset() = runBlocking {
        val bad = listOf("http://storage.googleapis.com/clip","https://other.test/clip",
            "https://user@storage.googleapis.com/a","https://storage.googleapis.com:9443/clip",
            "https://firebasestorage.googleapis.com.other.test/clip", "https://storage.googleapis.com/clip#fragment",
            "https://storage.googleapis.com/cover")
        for (url in bad) {
            var started = 0
            val failure = runCatching { postNativeVideo(draft(),"",listOf("an"),send={_,_->started++;start(url)},
                upload={_,_->error("Unexpected upload")}) }.exceptionOrNull()
            assertEquals(1,started); assertTrue(failure is AppError); assertFalse(failure?.message.orEmpty().contains(url))
        }
    }

    @Test fun uploadFailureAndUnconfirmedPublishNeverReplay() = runBlocking {
        for (failAt in listOf("/cover", "/clip", "video/publish")) {
            val steps = mutableListOf<String>()
            val failure = runCatching { postNativeVideo(draft(),"",listOf("an"),send={path,_->
                steps += path
                if (path == "video/start") start() else json("published" to true)
            }, upload={url,_->
                steps += url.encodedPath
                if (url.encodedPath == failAt) throw AppError("unconfirmed")
            }) }.exceptionOrNull()
            assertTrue(failure is AppError)
            assertEquals(failAt,steps.last()); assertEquals(steps.distinct(),steps)
        }
    }

    @Test fun outOfRangeMetadataAndRecipientsPreventStart() = runBlocking {
        for ((input,people) in listOf(draft(30.01) to listOf("an"),draft(Double.NaN) to listOf("an"),
            draft(size=300001) to listOf("an"),draft() to emptyList(), draft() to List(101) { "friend"+it })) {
            val failure = runCatching { postNativeVideo(input,"",people,send={_,_->error("Unexpected start")},
                upload={_,_->error("Unexpected upload")}) }.exceptionOrNull()
            assertTrue(failure is AppError)
        }
    }
}
