package app.locketqmst.mobile

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaCodec
import android.media.MediaCodecInfo.CodecCapabilities
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.SystemClock
import androidx.core.content.FileProvider
import kotlinx.coroutines.*
import java.io.File
import java.util.UUID

internal object RecapVideo {
    const val SECONDS_PER_PHOTO = 2
    private const val WIDTH = 720
    private const val HEIGHT = 1280
    private const val FPS = 4
    private const val FRAMES_PER_PHOTO = FPS * SECONDS_PER_PHOTO
    private const val PIXELS = WIDTH * HEIGHT

    // The chooser grants read access to just this local video. Keep the file
    // long enough for the receiving app to read it after the chooser closes.
    suspend fun share(ctx:Context, images:List<Bitmap>, title:String, theme:StoryTheme, stillAllowed:()->Boolean) {
        require(images.size in 1..4)
        val dir = File(ctx.cacheDir,"shared_pictures")
        val file = File(dir,"QMST-Recap-" + UUID.randomUUID() + ".mp4")
        var shared = false
        try {
            withContext(Dispatchers.Default) {
                dir.mkdirs()
                dir.listFiles()?.filter { it.name.startsWith("QMST-Recap-") && it.lastModified()<System.currentTimeMillis()-3_600_000 }
                    ?.forEach { it.delete() }
                encode(file,images,title,theme)
            }
            currentCoroutineContext().ensureActive()
            if (!stillAllowed()) return
            val uri = FileProvider.getUriForFile(ctx,ctx.packageName+".photos",file)
            val send = Intent(Intent.ACTION_SEND).setType("video/mp4").putExtra(Intent.EXTRA_STREAM,uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            send.clipData = ClipData.newUri(ctx.contentResolver,"QMST Recap",uri)
            ctx.startActivity(Intent.createChooser(send,"Chia sẻ video"))
            shared = true
        } finally {
            if (!shared) file.delete()
        }
    }

    private suspend fun encode(file:File, images:List<Bitmap>, title:String, theme:StoryTheme) {
        val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC,WIDTH,HEIGHT).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT,CodecCapabilities.COLOR_FormatYUV420Flexible)
            setInteger(MediaFormat.KEY_BIT_RATE,2_500_000)
            setInteger(MediaFormat.KEY_FRAME_RATE,FPS)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,SECONDS_PER_PHOTO)
        }
        val encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        try {
            encoder.configure(format,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE)
            encoder.start()
            val muxer = MediaMuxer(file.absolutePath,MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            try {
                val info = MediaCodec.BufferInfo()
                val pixels = IntArray(PIXELS)
                val yuv = ByteArray(PIXELS*3/2)
                var track = -1
                var frame = 0
                var submittedEnd = false
                var samples = 0
                var lastProgress = SystemClock.elapsedRealtime()
                while (true) {
                    currentCoroutineContext().ensureActive()
                    check(SystemClock.elapsedRealtime()-lastProgress < 15_000)
                    val slot = if (submittedEnd) -1 else encoder.dequeueInputBuffer(10_000)
                    if (slot >= 0) {
                        val timeUs = frame*1_000_000L/FPS
                        if (frame == images.size*FRAMES_PER_PHOTO) {
                            encoder.queueInputBuffer(slot,0,0,timeUs,MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            submittedEnd = true
                        } else {
                            if (frame % FRAMES_PER_PHOTO == 0) {
                                val slide = StoryRenderer.render(listOf(images[frame/FRAMES_PER_PHOTO]),title,theme)
                                val resized = try { Bitmap.createScaledBitmap(slide,WIDTH,HEIGHT,true) } finally { slide.recycle() }
                                try { resized.getPixels(pixels,0,WIDTH,0,0,WIDTH,HEIGHT) } finally { resized.recycle() }
                                convert(pixels,yuv)
                            }
                            // Flexible input may be planar or interleaved with row padding.
                            val planes = checkNotNull(encoder.getInputImage(slot)).planes
                            var start = 0
                            for ((index,plane) in planes.withIndex()) {
                                val width = if (index==0) WIDTH else WIDTH/2
                                val height = if (index==0) HEIGHT else HEIGHT/2
                                val dst = plane.buffer
                                val offset = dst.position()
                                val step = plane.pixelStride
                                for (row in 0 until height) {
                                    val base = offset+row*plane.rowStride
                                    if (step==1) { dst.position(base); dst.put(yuv,start,width) }
                                    else for (x in 0 until width) dst.put(base+x*step,yuv[start+x])
                                    start+=width
                                }
                            }
                            encoder.queueInputBuffer(slot,0,yuv.size,timeUs,0)
                            frame++
                        }
                        lastProgress = SystemClock.elapsedRealtime()
                    }
                    val output = encoder.dequeueOutputBuffer(info,if (slot<0) 10_000 else 0)
                    if (output==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        track = muxer.addTrack(encoder.outputFormat)
                        muxer.start()
                    } else if (output>=0) {
                        try {
                            if (info.size>0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG==0) {
                                muxer.writeSampleData(track,checkNotNull(encoder.getOutputBuffer(output)),info)
                                samples++
                            }
                        } finally { encoder.releaseOutputBuffer(output,false) }
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM!=0) break
                        lastProgress = SystemClock.elapsedRealtime()
                    }
                }
                check(samples>0)
                muxer.stop()
            } finally { muxer.release() }
        } finally { encoder.release() }
    }

    // The renderer produces opaque sRGB cards. Convert each card once to
    // limited-range BT.601 Y, U and V samples, then reuse it for each timestamp.
    private fun convert(pixels:IntArray, yuv:ByteArray) {
        var uv = PIXELS
        for (y in 0 until HEIGHT) for (x in 0 until WIDTH) {
            val i = y*WIDTH+x
            val rgb = pixels[i]
            val r = (rgb ushr 16) and 255
            val g = (rgb ushr 8) and 255
            val b = rgb and 255
            yuv[i] = (((66*r+129*g+25*b+128) shr 8)+16).toByte()
            if ((y or x) and 1 == 0) {
                yuv[uv] = (((-38*r-74*g+112*b+128) shr 8)+128).toByte()
                yuv[uv+PIXELS/4] = (((112*r-94*g-18*b+128) shr 8)+128).toByte()
                uv++
            }
        }
    }
}
