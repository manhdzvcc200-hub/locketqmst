package app.locketqmst.mobile

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import kotlinx.coroutines.*

private fun recordingFile(ctx: Context): File {
    val dir = File(ctx.cacheDir,"video_capture").apply { mkdirs() }
    dir.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 86_400_000L }?.forEach { it.delete() }
    return File.createTempFile("video-", ".mp4", dir)
}

private fun checkVideo(file: File): VideoDraft {
    // Validate the MP4 container instead of trusting a file extension reported by a picker.
    val header = ByteArray(64)
    val length = file.inputStream().use { it.read(header) }
    val size = ByteBuffer.wrap(header).int
    val brands = setOf("isom","iso2","iso3","iso4","iso5","iso6","iso7","iso8","iso9","mp41","mp42","avc1","M4V ","MSNV")
    if (length < 16 || size < 16 || size > file.length() || String(header,4,4,Charsets.US_ASCII) != "ftyp" ||
        (8..minOf(length,size)-4 step 4).none { it != 12 && String(header,it,4,Charsets.US_ASCII) in brands })
        throw AppError("Hãy chọn video định dạng MP4.")
    val media = MediaMetadataRetriever()
    try {
        media.setDataSource(file.absolutePath)
        val ms = media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
        if (ms !in 1..30_000L) throw AppError("Chọn video MP4 dài tối đa 30 giây.")
        val width = media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
        val height = media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
        if (minOf(width,height) < 1) throw AppError("Không tìm thấy hình ảnh trong video.")
        val ratio = minOf(1.0, 1280.0 / maxOf(width,height))
        val preview = if (Build.VERSION.SDK_INT >= 27) media.getScaledFrameAtTime(0,
            MediaMetadataRetriever.OPTION_CLOSEST_SYNC, (width*ratio).toInt().coerceAtLeast(1), (height*ratio).toInt().coerceAtLeast(1))
            else media.getFrameAtTime(0,MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
        val image = square(preview ?: throw AppError("Chưa đọc được ảnh bìa video."),720)
        for (quality in listOf(90,80,65,45)) {
            val buffer = ByteArrayOutputStream()
            if (image.compress(Bitmap.CompressFormat.JPEG,quality,buffer) && buffer.size() in 1..300_000)
                return VideoDraft(file,buffer.toByteArray(),ms/1000.0)
        }
        throw AppError("Chưa tạo được ảnh bìa video.")
    } finally { media.release() }
}

@Composable internal fun NativeVideo(s: MobileState) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var issue by remember { mutableStateOf("") }
    var recording by remember { mutableStateOf<File?>(null) }
    val video = s.video
    fun stageVideo(file: File, uri: Uri? = null) {
        busy = true
        issue = ""
        scope.launch {
            try {
                val draft = withContext(Dispatchers.IO) {
                    if (uri != null) {
                        if (uri.scheme != "content") throw AppError("Hãy chọn video từ thư viện.")
                        val buffer = ByteArray(64*1024)
                        val input = ctx.contentResolver.openInputStream(uri) ?: throw AppError("Chưa đọc được video.")
                        input.use { source -> file.outputStream().use { target ->
                            while (true) {
                                ensureActive()
                                val n = source.read(buffer)
                                if (n == -1) break
                                target.write(buffer,0,n)
                            }
                        } }
                    }
                    checkVideo(file)
                }
                if (s.panels.lastOrNull() == Panel.Video) {
                    s.video?.file?.delete()
                    s.video = draft
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                issue = (e as? AppError)?.message ?: "Không mở được video. Hãy chọn MP4 khác hoặc kiểm tra dung lượng máy."
            } finally {
                if (s.video?.file != file) file.delete()
                busy = false
            }
        }
    }
    val library = rememberLauncherForActivityResult(PickVisualMedia()) { uri ->
        if (uri != null) try { stageVideo(recordingFile(ctx),uri) }
        catch (_: Exception) { issue = "Chưa đủ chỗ lưu video trên máy." }
    }
    val recorder = rememberLauncherForActivityResult(StartActivityForResult()) { result ->
        val file = recording
        recording = null
        if (file != null) {
            if (result.resultCode == Activity.RESULT_OK) stageVideo(file, result.data?.data?.takeIf { file.length() == 0L })
            else file.delete()
        }
    }
    fun record() {
        try {
            val file = recordingFile(ctx)
            recording = file
            val uri = FileProvider.getUriForFile(ctx,ctx.packageName+".photos",file)
            val intent = Intent(MediaStore.ACTION_VIDEO_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT,uri)
                putExtra(MediaStore.EXTRA_DURATION_LIMIT,30)
                clipData = ClipData.newRawUri("Video",uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            recorder.launch(intent)
        } catch (_: Exception) {
            recording?.delete(); recording = null
            issue = "Không thể mở máy quay. Bạn có thể chọn video từ thư viện."
        }
    }
    val permission = rememberLauncherForActivityResult(RequestPermission()) { granted ->
        if (granted) record() else issue = "Cho phép camera để quay hoặc chọn video từ thư viện."
    }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Video")
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (busy) Progress()
            Hint(issue,warning=true)
            if (video == null) {
                Empty(Icons.Rounded.Videocam,"Video ngắn","Quay hoặc chọn video MP4 dài tối đa 30 giây.")
                Primary("Quay video",enabled=!busy,icon=Icons.Rounded.Videocam) {
                    if (ContextCompat.checkSelfPermission(ctx,Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) record()
                    else permission.launch(Manifest.permission.CAMERA)
                }
                Primary("Chọn video từ thư viện",enabled=!busy,primary=false,icon=Icons.Rounded.VideoLibrary) {
                    try { library.launch(PickVisualMediaRequest(PickVisualMedia.VideoOnly)) }
                    catch (_: Exception) { issue = "Không mở được thư viện video." }
                }
            } else {
                if (s.panels.lastOrNull() == Panel.Video) VideoPreview(video)
                Hint("%.1f giây · %.1f MB".format(video.seconds,video.file.length()/1048576.0))
                Field(s.videoCaption,{ s.videoCaption=it.takeCodePoints(200) },"Thêm chú thích…",lines=3)
                if (s.demo) Hint("Đăng nhập để gửi video. Bản thử chỉ xem trước trên máy.",center=true)
                else {
                    Hint("Video gốc chỉ được tải lên khi bạn xác nhận gửi.",center=true)
                    Primary("Chọn người nhận") { s.push(Panel.Recipients) }
                }
                TextButton(onClick=s::clearVideo) { Text("Bỏ video và chọn lại") }
            }
        }
    }
}

@Composable private fun VideoPreview(video: VideoDraft) {
    val context = LocalContext.current
    var failed by remember { mutableStateOf(false) }
    val preview = remember(video) { VideoView(context).apply {
        setMediaController(MediaController(context).also { it.setAnchorView(this) })
        setOnPreparedListener { seekTo(1) }
        setOnErrorListener { _,_,_ -> failed=true; true }
        setVideoPath(video.file.absolutePath)
    } }
    LifecycleResumeEffect(preview) { onPauseOrDispose { preview.pause() } }
    DisposableEffect(preview) { onDispose { preview.stopPlayback() } }
    if (failed) Hint("Máy không phát được video này.",warning=true)
    else {
        AndroidView(factory = { preview }, modifier=Modifier.fillMaxWidth().aspectRatio(1f))
        TextButton(onClick={ if (preview.isPlaying) preview.pause() else preview.start() }) { Text("Phát / Tạm dừng") }
    }
}
