package app.locketqmst.mobile

import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import kotlinx.coroutines.*
import android.Manifest
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.provider.Settings
import android.view.ViewGroup
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.*
import androidx.camera.core.*
import androidx.camera.view.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Observer
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import java.time.*
import java.time.format.DateTimeFormatter
import kotlin.math.*

private class PendingCapture {
    var received by mutableStateOf(false)
}

private const val CAMERA_ACTIVATED = "activated"
private fun cameraPreferences(context: Context) = context.getSharedPreferences("camera", Context.MODE_PRIVATE)
private fun cameraAllowed(context: Context) =
    ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

internal fun shouldOpenCamera(context: Context): Boolean =
    cameraPreferences(context).getBoolean(CAMERA_ACTIVATED, false) && cameraAllowed(context)

@Composable internal fun Confirm(title:String,message:String,yes:String,close:()->Unit,confirm:()->Unit) {
    AlertDialog(onDismissRequest=close,title={Head(title)},text={Text(message)},confirmButton={TextButton(onClick=confirm) {Text(yes,color=Pink)}},dismissButton={TextButton(onClick=close) {Text("Quay lại")}})
}
@Composable internal fun Capture(s:MobileState) {
    val ctx=LocalContext.current as MainActivity
    var discard by remember {mutableStateOf(false)}
    val frameMode=s.boothMode
    var tool by remember {mutableStateOf<CameraTool?>(null)}
    var newBooth by remember {mutableStateOf<LoadedFrame?>(null)}
    var taking by remember {mutableStateOf(false)}
    val scope=rememberCoroutineScope();var importing by remember {mutableStateOf(false)}
    fun usePhoto(photo:Bitmap) {
        if(s.draft!=null) return
        if(s.boothMode) {
            if(s.frames.size>=s.requiredPhotos) return
            val size = s.boothTileSize
            s.frames.add(if (photo.width == size && photo.height == size) photo else square(photo, size))
            if(s.frames.size==s.requiredPhotos) {
                s.draft=s.boothFrame?.let { boothPhoto(s.frames,it) } ?: collage(s.frames)
                s.boothResult=true
            }
        } else s.draft=photo
    }
    val picker=rememberLauncherForActivityResult(PickVisualMedia()) {uri->
        if(uri!=null) scope.launch {
            importing=true
            try {usePhoto(withContext(Dispatchers.IO) {libraryPhoto(ctx,uri)})}
            catch(e:Exception) {if(e !is CancellationException) s.notice="Chưa mở được ảnh này. Hãy thử ảnh khác."}
            finally {importing=false}
        }
    }
    val choose={picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))}
    fun changeBooth(frame:LoadedFrame?) {
        s.frames.clear();s.boothFrame=frame;s.boothMode=true;s.boothResult=false;s.selectedFrame=null
    }
    val busy=importing || taking
    BoxWithConstraints(Modifier.fillMaxSize(),contentAlignment=Alignment.TopCenter) {
        val controls=if(s.draft!=null) 312.dp else if(frameMode) 306.dp else 237.dp
        val width=(maxHeight-controls).coerceIn(240.dp,520.dp)
        val scroll=rememberScrollState()
        LaunchedEffect(s.draft!=null) { scroll.scrollTo(0) }
        Column(Modifier.widthIn(max=width+32.dp).fillMaxWidth().verticalScroll(scroll).padding(horizontal=16.dp,vertical=8.dp),
            horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(10.dp)) {
            val draft=s.draft
            if(draft!=null) {
                Editor(s,draft,{discard=true},{tool=it})
                if(s.boothResult && s.frames.isNotEmpty()) TextButton(onClick={
                    s.frames.removeAt(s.frames.lastIndex);s.draft=null;s.boothResult=false;s.centerPhoto();s.look=Look.ORIGINAL
                }) {Text("Chụp lại ô cuối")}
            } else {
                Finder(s,frameMode,importing,choose,::usePhoto,{taking=it},tool!=null || discard || newBooth!=null)
                if(frameMode && s.frames.isNotEmpty()) Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically) {
                    Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(7.dp)) {
                        s.frames.forEach { Image(it.asImageBitmap(),"Ảnh đã chọn",Modifier.size(45.dp).clip(RoundedCornerShape(12.dp))) }
                    }
                    Action(Icons.AutoMirrored.Rounded.Undo,"Bỏ tấm cuối",!busy) {if(s.frames.isNotEmpty()) s.frames.removeAt(s.frames.lastIndex)}
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    CameraOption(if(frameMode) "Ảnh đơn" else "Ghép 4 ảnh",if(frameMode) Icons.Rounded.PhotoCamera else Icons.Rounded.GridView,Modifier.weight(1f),false,!busy) {
                        if(frameMode && s.frames.isNotEmpty()) discard=true
                        else if(frameMode) {s.boothFrame=null;s.boothMode=false} else changeBooth(null)
                    }
                    CameraOption("Khung PTB",Icons.Rounded.PhotoLibrary,Modifier.weight(1f),true,!busy) {tool=CameraTool.BOOTH}
                }
                if(frameMode) Hint((s.boothFrame?.item?.name ?: "Lưới 2 × 2")+" · Chụp hoặc chọn ảnh cho từng ô.",center=true)
                if(!frameMode) TextButton(onClick={s.push(Panel.Video)},enabled=!busy) {Text("Quay hoặc chọn video")}
            }
        }
    }
    tool?.let { active -> CameraLibrarySheet(s,active,{tool=null}) { frame ->
        tool=null
        if(active==CameraTool.BOOTH) {
            if(s.frames.isNotEmpty()) newBooth=frame else changeBooth(frame)
        } else s.selectedFrame=frame
    } }
    newBooth?.let { next->Confirm("Đổi khung PTB?","Các ô đã chụp sẽ được xóa để bắt đầu khung mới.","Đổi khung",{newBooth=null}) { changeBooth(next);newBooth=null } }
    if(discard) Confirm("Bỏ ảnh đang chỉnh?","Ảnh gốc trong thư viện vẫn được giữ lại.","Bỏ ảnh",{discard=false}) {
        discard=false;s.clearDraft()
    }
}
private val MobileState.boothTileSize get() = if (boothFrame == null) 540 else 840

@Composable private fun Finder(s:MobileState,booth:Boolean,importing:Boolean,pick:()->Unit,accept:(Bitmap)->Unit,taking:(Boolean)->Unit,paused:Boolean) {
    val ctx=LocalContext.current;val owner=LocalLifecycleOwner.current
    val feedback=LocalHapticFeedback.current;val scope=rememberCoroutineScope()
    val main=remember { ContextCompat.getMainExecutor(ctx) }
    var permitted by remember {mutableStateOf(cameraAllowed(ctx))};var denied by rememberSaveable {mutableStateOf(false)}
    var resumed by remember {mutableStateOf(false)}
    var cameraSession by remember {mutableIntStateOf(0)}
    var problem by remember {mutableStateOf("")};var front by rememberSaveable {mutableStateOf(false)}
    var ready by remember {mutableStateOf(false)};var swap by remember {mutableStateOf(false)}
    var flashCapable by remember {mutableStateOf(false)};var flash by remember {mutableStateOf(false)}
    var controller by remember {mutableStateOf<LifecycleCameraController?>(null)}
    var pending by remember { mutableStateOf<PendingCapture?>(null) }
    var loadingSample by remember { mutableStateOf(false) }
    val busy=pending!=null || loadingSample
    var timer by remember(booth) { mutableIntStateOf(0) }
    var counting by remember { mutableIntStateOf(0) }
    var sequence by remember { mutableStateOf(false) }
    fun stopTimer() { counting=0; sequence=false }
    fun clearCapture() {
        ready=false;stopTimer()
        pending=null;taking(loadingSample)
    }
    val permission=rememberLauncherForActivityResult(RequestPermission()) { ok ->permitted=ok;denied=!ok;problem="" }
    LifecycleResumeEffect(owner, lifecycleOwner = owner) {
        resumed=true;permitted=cameraAllowed(ctx);problem="";if(permitted) denied=false
        onPauseOrDispose {
            // Pause and resume can occur before Compose draws another frame.
            resumed=false;cameraSession++;clearCapture();controller?.unbind()
        }
    }
    fun enable() {
        if(denied) ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+ctx.packageName)))
        else if(!permitted) permission.launch(Manifest.permission.CAMERA)
        else problem=""
    }
    LaunchedEffect(busy,counting) { taking(busy || counting>0) }
    LaunchedEffect(paused,importing,booth) { if(paused || importing || !booth) stopTimer() }
    val preview=if(permitted && resumed && !importing && !paused && problem.isBlank()) {
        remember(ctx,owner,front,cameraSession) { PreviewView(ctx).apply {
            implementationMode=PreviewView.ImplementationMode.COMPATIBLE
            scaleType=PreviewView.ScaleType.FILL_CENTER
            layoutParams=ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT)
            contentDescription="Hình ảnh từ camera"
        } }
    } else null
    if(preview!=null) {
        DisposableEffect(preview) {
            var attached=true
            val session=cameraSession
            ready=false;flash=false;flashCapable=false;swap=false
            val lens=runCatching { LifecycleCameraController(ctx).apply {
                setEnabledUseCases(CameraController.IMAGE_CAPTURE)
                imageCaptureMode=ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY
            } }.getOrNull()
            // Binding alone does not mean CameraX has attached a surface and started the sensor.
            val stream=Observer<PreviewView.StreamState> { state ->
                if(attached && resumed && cameraSession==session) {
                    ready=state==PreviewView.StreamState.STREAMING && lens?.cameraInfo!=null
                    if(ready) {
                        flashCapable=lens?.cameraInfo?.hasFlashUnit()==true
                        if(!shouldOpenCamera(ctx)) cameraPreferences(ctx).edit().putBoolean(CAMERA_ACTIVATED,true).apply()
                    }
                }
            }
            if(lens==null) problem="Chưa khởi động được camera."
            else {
                controller=lens
                val future=lens.initializationFuture
                future.addListener({
                    if(attached && resumed && cameraSession==session) try {
                        future.get()
                        val rear=lens.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)
                        val selfie=lens.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA)
                        check(rear || selfie)
                        val useFront=(!rear || front) && selfie
                        lens.cameraSelector=if(useFront) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
                        preview.controller=lens
                        lens.bindToLifecycle(owner);swap=rear && selfie
                        preview.previewStreamState.observe(owner,stream)
                    } catch(_:Exception) {problem="Chưa mở được camera. Hãy thử lại hoặc chọn ảnh có sẵn.";ready=false}
                },main)
            }
            onDispose {
                attached=false;clearCapture()
                preview.previewStreamState.removeObserver(stream)
                preview.controller=null;lens?.unbind();controller=null
            }
        }
        LaunchedEffect(preview,ready) {
            if(!ready) {
                delay(25_000L)
                if(!ready) problem="Camera chưa sẵn sàng. Hãy thử lại hoặc chọn ảnh có sẵn."
            }
        }
    }
    // The sensor and the decoder have separate deadlines on slow devices.
    LaunchedEffect(pending, pending?.received) {
        val shot = pending ?: return@LaunchedEffect
        val received = shot.received
        delay(if (received) 15_000L else 30_000L)
        if (pending === shot && shot.received == received) {
            pending = null
            stopTimer()
            if (received) s.notice = "Chưa xử lý được ảnh. Hãy thử lại."
            else problem = "Máy ảnh chưa phản hồi. Hãy mở lại camera."
        }
    }
    fun shoot() {
        if (busy || importing || !resumed || paused || !ready || pending != null) return
        val camera = controller ?: return
        val shot = PendingCapture()
        pending = shot
        feedback.performHapticFeedback(HapticFeedbackType.LongPress)
        val mirror = camera.cameraSelector == CameraSelector.DEFAULT_FRONT_CAMERA
        val tile = if (booth) s.boothTileSize else null
        fun current() = scope.isActive && resumed && controller === camera && pending === shot &&
            s.tab == Tab.CAMERA && s.panels.isEmpty() && s.draft == null
        fun failed() {
            if (current()) {
                stopTimer()
                pending = null
                s.notice = "Chưa chụp được ảnh. Hãy thử lại."
            }
        }
        try {
            val mode = if (flash && flashCapable) ImageCapture.FLASH_MODE_ON else ImageCapture.FLASH_MODE_OFF
            if (camera.imageCaptureFlashMode != mode) camera.imageCaptureFlashMode = mode
            camera.takePicture(main, object : ImageCapture.OnImageCapturedCallback() {
                override fun onError(exception: ImageCaptureException) = failed()
                override fun onCaptureSuccess(image: ImageProxy) {
                    if (!current() || shot.received) {
                        image.close()
                        return
                    }
                    shot.received = true
                    // Enter the finally block even if the tab closes before dispatch.
                    scope.launch(start = CoroutineStart.UNDISPATCHED) {
                        try {
                            val photo = try {
                                withContext(Dispatchers.Default) { capturedPhoto(image, mirror, tile) }
                            } finally { image.close() }
                            if (!current()) return@launch
                            accept(photo)
                            if (sequence && s.boothMode && s.draft == null && s.frames.size < s.requiredPhotos) counting = timer
                            else stopTimer()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (_: Exception) {
                            failed()
                        } finally {
                            if (pending === shot) {
                                pending = null
                                taking(counting > 0)
                            }
                        }
                    }
                }
            })
        } catch (_: Exception) { failed() }
    }
    LaunchedEffect(counting,ready,resumed,paused,importing,busy) {
        if(counting==0) return@LaunchedEffect
        if(!ready || !resumed || paused || importing) { stopTimer();return@LaunchedEffect }
        if(busy) return@LaunchedEffect
        delay(1000)
        if(counting>0 && --counting==0 && resumed && ready) shoot()
    }
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Action(if(flash) Icons.Rounded.FlashOn else Icons.Rounded.FlashOff,if(flash) "Tắt đèn flash" else "Bật đèn flash",ready && flashCapable && !busy,if(flash) Honey else PageText) {flash=!flash}
        Text(if(booth) "Tấm "+(s.frames.size+1)+" / "+s.requiredPhotos else "Camera",Modifier.weight(1f),fontWeight=FontWeight.Bold,textAlign=TextAlign.Center,fontSize=18.sp)
        if(s.demo) Action(Icons.Rounded.Collections,"Dùng ảnh mẫu",!busy && !importing && counting==0) {
            loadingSample=true
            val id=listOf(R.drawable.highland,R.drawable.afterglow,R.drawable.mooncamp)[s.frames.size%3]
            scope.launch {try {accept(withContext(Dispatchers.IO) {android.graphics.BitmapFactory.decodeResource(ctx.resources,id)})} finally {loadingSample=false;taking(false)}}
        }
        Action(if(timer==0) Icons.Rounded.TimerOff else Icons.Rounded.Timer,
            if(timer==0) "Hẹn giờ chụp" else "Hẹn giờ $timer giây",!busy && counting==0,if(timer>0) Honey else PageText) {
            timer=when(timer) { 0->3; 3->5; else->0 }
        }
    }
    Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(32.dp)).background(SurfaceShade),contentAlignment=Alignment.Center) {
        if(preview!=null) {
            key(preview) { AndroidView(factory={preview},modifier=Modifier.fillMaxSize()) }
            if(!ready || busy) Progress()
        } else if(importing || (permitted && problem.isBlank())) Progress()
        else Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(18.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(9.dp)) {
            Icon(Icons.Rounded.PhotoCamera,null,Modifier.size(48.dp),tint=Honey)
            Hint(when {denied -> "Cho phép camera trong Cài đặt hoặc chọn ảnh có sẵn.";problem.isNotEmpty() -> problem;else -> "Ảnh chỉ được gửi khi bạn chọn người nhận và nhấn gửi."},center=true)
            Box(Modifier.widthIn(max=206.dp)) { Primary(if(denied) "Mở Cài đặt" else "Bật camera") {enable()} }
            TextButton(onClick=pick) {Text("Chọn từ thư viện",color=PageText,fontWeight=FontWeight.Bold)}
        }
        if(counting>0) Text(counting.toString(),Modifier.background(Color.Black.copy(.58f),CircleShape).padding(22.dp),color=Color.White,fontSize=42.sp,fontWeight=FontWeight.Bold)
        s.boothFrame?.let { frame ->
            val list=s.frames.toList()
            val small=remember(frame,list) { boothPhoto(list,frame,300) }
            Image(small.asImageBitmap(),"Xem trước · "+frame.item.name,Modifier.align(Alignment.TopEnd).padding(10.dp).size(74.dp).clip(RoundedCornerShape(13.dp)).border(1.dp,Color.White.copy(.65f),RoundedCornerShape(13.dp)))
        }
    }
    Row(Modifier.fillMaxWidth().padding(horizontal=20.dp),horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically) {
        Action(Icons.Rounded.PhotoLibrary,"Chọn ảnh",!busy && !importing && counting==0,click=pick)
        Box(Modifier.size(82.dp).clip(CircleShape).clickable(enabled=!busy && !importing && !paused && resumed && (ready || !permitted || problem.isNotEmpty()),role=Role.Button) {
                if(counting>0) stopTimer()
                else if(!ready) enable()
                else if(timer>0) { sequence=booth; counting=timer }
                else shoot()
            }.semantics {contentDescription=if(counting>0) "Dừng đếm ngược" else if(ready) "Chụp ảnh" else "Mở camera"}.border(4.dp,Honey,CircleShape).padding(8.dp).background(if(counting>0) Pink else if(ready) Color.White else Muted,CircleShape))
        Action(Icons.Rounded.Cameraswitch,"Đổi camera",ready && swap && !busy && counting==0) {front=!front}
    }
    if(timer>0) Hint(if(counting>0) "Chạm nút chụp để dừng" else if(booth) "Tự chụp mỗi ô sau $timer giây" else "Hẹn giờ $timer giây",center=true)
}

@Composable private fun Editor(s:MobileState,image:Bitmap,discard:()->Unit,open:(CameraTool)->Unit) {
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Action(Icons.Rounded.Close,"Bỏ ảnh",click=discard)
        Text("Ảnh của bạn",Modifier.weight(1f),fontWeight=FontWeight.Bold,fontSize=18.sp,textAlign=TextAlign.Center)
        Action(Icons.AutoMirrored.Rounded.RotateRight,"Xoay 90 độ") {s.draft=turn(image);s.centerPhoto()}
    }
    BoxWithConstraints(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(30.dp)).background(Color.Black)) {
        val side=constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val ratio=min(image.width,image.height).toFloat().coerceAtLeast(1f)
        val state=rememberTransformableState { zoom,pan,_ ->
            s.zoom=(s.zoom*zoom).coerceIn(1f,4f)
            val boundX=(image.width/ratio*s.zoom-1)/2;val boundY=(image.height/ratio*s.zoom-1)/2
            s.x=(s.x+pan.x/side).coerceIn(-boundX,boundX);s.y=(s.y+pan.y/side).coerceIn(-boundY,boundY)
        }
        val tone=remember(s.look) {s.look.matrix()?.let {ColorFilter.colorMatrix(ColorMatrix(it.array))}}
        Image(image.asImageBitmap(),"Kéo hoặc chụm hai ngón tay để căn ảnh",Modifier.fillMaxSize().transformable(state).graphicsLayer {
            translationX=s.x*side;translationY=s.y*side;scaleX=s.zoom;scaleY=s.zoom;clip=false
        },contentScale=ContentScale.Crop,colorFilter=tone)
        s.selectedFrame?.let { Image(it.bitmap.asImageBitmap(),it.item.name,Modifier.fillMaxSize(),contentScale=ContentScale.Fit) }
        s.preset?.let { if(s.caption.isNotBlank()) CaptionChip(it,s.caption,Modifier.align(Alignment.BottomCenter).padding(horizontal=12.dp,vertical=19.dp).widthIn(max=260.dp)) }
        IconButton(onClick=s::centerPhoto,modifier=Modifier.align(Alignment.TopEnd).padding(10.dp).background(Color.Black.copy(.55f),CircleShape)) { Icon(Icons.Rounded.CenterFocusStrong,"Căn giữa ảnh",tint=Color.White) }
    }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically) {
        Action(Icons.Rounded.Flip,"Lật ảnh") {s.draft=turn(image,mirror=true);s.x = -s.x}
        Look.entries.forEach { option -> FilterChip(selected=option==s.look,onClick={s.look=option},label={Text(option.title)},
            colors=FilterChipDefaults.filterChipColors(selectedContainerColor=Sun,selectedLabelColor=Ink)) }
    }
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        CameraOption("Caption",Icons.Rounded.TextFields,Modifier.weight(1f),s.preset!=null,true) {open(CameraTool.CAPTION)}
        CameraOption("Khung ảnh",Icons.Rounded.FilterFrames,Modifier.weight(1f),s.selectedFrame!=null,true) {open(CameraTool.FRAME)}
    }
    Field(s.caption,{s.caption=it.takeCodePoints(200)},"Thêm chú thích…",keyboard=KeyboardOptions(imeAction=ImeAction.Done),lines=3,
        trailing={Text(""+s.caption.codePointCount(0,s.caption.length)+"/200",Modifier.padding(end=10.dp),color=Muted,fontSize=12.sp)})
    Primary("Chọn người nhận",icon=Icons.AutoMirrored.Rounded.Send) {s.push(Panel.Recipients)}
}
internal fun String.takeCodePoints(limit:Int) = if(codePointCount(0,length)<=limit) this else substring(0,offsetByCodePoints(0,limit))
internal fun localDate(value:Instant):String=DateTimeFormatter.ofPattern("HH:mm · dd/MM/yyyy").withZone(ZoneId.systemDefault()).format(value)
private fun pickTime(ctx:Context,time:Instant,done:(Instant)->Unit) {
    val now=Instant.now();val at=time.atZone(ZoneId.systemDefault())
    DatePickerDialog(ctx,{ _,year,month,day ->
        TimePickerDialog(ctx,{_,hour,minute ->
            done(LocalDateTime.of(year,month+1,day,hour,minute).atZone(ZoneId.systemDefault()).toInstant())
        },at.hour,at.minute,true).show()
    },at.year,at.monthValue-1,at.dayOfMonth).apply {
        datePicker.minDate=now.toEpochMilli();datePicker.maxDate=now.plusSeconds(604800).toEpochMilli()
    }.show()
}
@Composable internal fun Recipients(s:MobileState) {
    val ctx=LocalContext.current
    val video=s.video!=null
    var confirmVideo by remember { mutableStateOf(false) }
    if(confirmVideo) Confirm("Gửi video?", "Video gốc và chú thích sẽ được gửi cho "+s.selected.size+" bạn đã chọn.","Gửi video",{ confirmVideo=false }) {
        confirmVideo=false; s.publishVideo()
    }
    var term by rememberSaveable {mutableStateOf("")}
    val all=s.friends.map {it.id}.toSet()
    val results=s.friends.filter {it.matches(term)}
    LaunchedEffect(Unit) { s.load("friends"); s.selected=s.selected.intersect(s.friends.map {it.id}.toSet()) }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Gửi đến")
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),contentPadding=PaddingValues(horizontal=18.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            item {Search(term,{term=it}); Loading(s,"friends")}
            if(!video && !s.demo && s.gold) item {
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                    Text("Hẹn giờ đăng",Modifier.weight(1f),fontWeight=FontWeight.Bold)
                    Switch(checked=s.schedule!=null,onCheckedChange={s.schedule=if(it) Instant.now().plusSeconds(600).truncatedTo(java.time.temporal.ChronoUnit.MINUTES) else null},enabled=!s.writing)
                }
                s.schedule?.let {date ->
                    TextButton(onClick={pickTime(ctx,date) {s.schedule=it}},enabled=!s.writing) {Icon(Icons.Rounded.EditCalendar,null);Text("  "+localDate(date))}
                    Hint("Giờ trên điện thoại, trong 7 ngày tới.")
                }
            }
            if(all.isEmpty() && "friends" in s.complete) item {Hint(if(video) "Bạn cần có bạn bè để gửi video." else "Bạn cần có bạn bè để gửi ảnh.")}
            if(all.isNotEmpty() && term.isBlank()) item {
                TextButton(onClick={s.selected=if(s.selected==all) emptySet() else all},enabled=!s.writing) {Text(if(s.selected==all) "Bỏ chọn tất cả" else "Chọn tất cả ("+all.size+")")}
            }
            if(results.isEmpty() && term.isNotBlank()) item { Hint("Không có bạn trùng tên.") }
            items(results,key={it.id}) { p ->
                val picked=p.id in s.selected
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).clickable(enabled=!s.writing,role=Role.Checkbox) {s.selected=if(picked) s.selected-p.id else s.selected+p.id}
                    .semantics {selected=picked},verticalAlignment=Alignment.CenterVertically) {
                    PersonRow(p,Modifier.weight(1f))
                    Icon(if(picked) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,null,tint=if(picked) Honey else Muted,modifier=Modifier.size(28.dp))
                }
            }
        }
        Column(Modifier.fillMaxWidth().padding(horizontal=18.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(10.dp),horizontalAlignment=Alignment.CenterHorizontally) {
            if(s.demo) Hint("Ảnh thử chỉ ở trên máy và mất khi thoát bản thử.",center=true)
            val title=if(s.demo) "Thêm vào bản thử" else (if(s.schedule==null) "Gửi cho " else "Đặt lịch cho ")+s.selected.size+" bạn"
            if(video) {
                if(s.selected.size > 100) Hint("Mỗi video gửi tối đa 100 người nhận.",warning=true)
                if(s.writing) Hint("Đang gửi video…")
                Primary("Gửi video cho "+s.selected.size+" bạn",enabled=s.selected.size in 1..100,busy=s.writing) { confirmVideo=true }
            } else Primary(title,enabled=s.selected.isNotEmpty(),busy=s.writing) {s.publish()}
        }
    }
}
