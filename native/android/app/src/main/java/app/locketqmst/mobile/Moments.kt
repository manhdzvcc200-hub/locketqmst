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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import kotlinx.coroutines.*
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.foundation.gestures.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import androidx.core.graphics.drawable.toBitmap
import androidx.lifecycle.compose.LifecycleResumeEffect
import coil.compose.*
import coil.imageLoader
import coil.request.CachePolicy
import coil.request.ImageRequest
import java.io.File
import java.util.UUID

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun Screen(s:MobileState,tab:Tab,content:LazyListScope.()->Unit) {
    val list=rememberLazyListState()
    val tight=tab==Tab.PROFILE && CompactProfile
    val active=when(tab) {
        Tab.HOME -> if(s.mine) "history" else "feed"
        Tab.PROFILE -> "history"
        Tab.INBOX -> "conversations"
        else -> "friends"
    }
    var last by rememberSaveable { mutableIntStateOf(s.collapseCount) }
    LaunchedEffect(s.collapseCount) {
        if(last!=s.collapseCount && s.tab==tab) list.animateScrollToItem(0)
        last=s.collapseCount
    }
    PullToRefreshBox(isRefreshing=active in s.loading,onRefresh={s.visit(tab,true)},modifier=Modifier.fillMaxSize()) {
        LazyColumn(state=list,modifier=Modifier.fillMaxSize(),contentPadding=if(tab==Tab.PROFILE) PaddingValues(horizontal=10.dp,vertical=if(tight) 4.dp else 8.dp) else PaddingValues(horizontal=18.dp,vertical=15.dp),
            verticalArrangement=Arrangement.spacedBy(if(tight) 8.dp else if(tab==Tab.PROFILE) 12.dp else 16.dp),content=content)
    }
}
@Composable internal fun Loading(s:MobileState,key:String) {
    val problem=s.errors[key]
    if(problem!=null) Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally) {
        Hint(problem,center=true,warning=true); TextButton(onClick={s.refresh(key)}) { Text("Thử lại") }
    } else if(key in s.loading) Box(Modifier.fillMaxWidth().height(56.dp),contentAlignment=Alignment.Center) { Progress() }
}
@Composable internal fun Empty(icon:ImageVector,title:String,detail:String) {
    Column(Modifier.fillMaxWidth().padding(horizontal=20.dp,vertical=28.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(10.dp)) {
        Icon(icon,null,tint=Honey,modifier=Modifier.size(42.dp));Head(title);Hint(detail,center=true)
    }
}
internal fun imageRequest(context:Context,source:Any,side:Int=1080)=ImageRequest.Builder(context).data(source)
    .size(side,side).diskCachePolicy(CachePolicy.DISABLED).crossfade(150).build()
@Composable internal fun Avatar(person:Person,side:Dp=48.dp) {
    val color=if(person.id.firstOrNull()?.code?.rem(2)==0) Color(0xff493866) else Color(0xff294f58)
    Box(Modifier.size(side).clip(CircleShape).background(color).clearAndSetSemantics { },contentAlignment=Alignment.Center) {
        Text(person.initials,color=Color.White,fontWeight=FontWeight.Bold,fontSize=(side.value*.34f/LocalDensity.current.fontScale).sp)
        val ctx=LocalContext.current
        if(person.localAvatar!=0) Image(painterResource(person.localAvatar),null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
        else https(person.avatar)?.let { url -> AsyncImage(remember(url) { imageRequest(ctx,url,240) },null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop) }
    }
}
@Composable internal fun Photo(s:MobileState,m:Moment,modifier:Modifier=Modifier) {
    var attempt by remember(m.id) { mutableIntStateOf(0) }
    val context = LocalContext.current
    val source:Any?=s.localPhotos[m.id] ?: m.art.takeIf { it!=0 } ?: https(m.image)
    Box(modifier.background(SurfaceShade),contentAlignment=Alignment.Center) {
        if(source!=null) key(attempt) {
            val req=remember(source) { imageRequest(context,source) }
            val image=rememberAsyncImagePainter(req,contentScale=ContentScale.Crop)
            Image(image,m.caption.ifBlank { "Ảnh của "+m.author.name },Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
            if(image.state is AsyncImagePainter.State.Error) Action(Icons.Rounded.Refresh,"Tải lại ảnh") { attempt++ }
            else if(image.state is AsyncImagePainter.State.Loading) Progress()
        } else Icon(Icons.Rounded.Image,"Ảnh chưa sẵn sàng",tint=Muted)
        if(https(m.video)!=null) Box(Modifier.size(52.dp).background(Color.Black.copy(.58f),CircleShape),contentAlignment=Alignment.Center) {Icon(Icons.Rounded.PlayArrow,"Video",Modifier.size(32.dp),tint=Color.White)}
    }
}
@Composable internal fun Timeline(s:MobileState) {
    val key=if(s.mine) "history" else "feed"
    val page=if(s.mine) s.history else s.feed
    Screen(s,Tab.HOME) {
        item("brand") {
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)) {
                BoxWithConstraints(Modifier.weight(1f)) {
                    if(maxWidth>=165.dp) Brand()
                    else if(maxWidth>=64.dp) Text("QMST",fontWeight=FontWeight.Black,color=Honey,fontSize=(19f/LocalDensity.current.fontScale.coerceAtLeast(1f)).sp,maxLines=1)
                    else Icon(Icons.Rounded.Favorite,"LocketQMST",tint=Honey)
                }
                Row(Modifier.clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer).clickable { s.push(Panel.Streak) }.heightIn(min=48.dp)
                    .padding(horizontal=10.dp).semantics(mergeDescendants=true) { contentDescription="Chuỗi "+s.streak+" ngày" },verticalAlignment=Alignment.CenterVertically) {
                    Icon(Icons.Rounded.LocalFireDepartment,null,Modifier.size(20.dp),tint=Honey)
                    Text(s.streak.toString(),fontWeight=FontWeight.Bold,color=Honey,fontSize=15.sp)
                }
                Box {
                    Action(Icons.Rounded.ChatBubbleOutline,"Hộp thư") { s.switch(Tab.INBOX) }
                    if(s.unread>0) Box(Modifier.align(Alignment.TopEnd).padding(4.dp).size(10.dp).background(Honey,CircleShape))
                }
                Action(Icons.Rounded.MoreHoriz,"Mở thêm công cụ") { s.push(Panel.Tools) }
            }
        }
        if(s.banner.isNotBlank()) item("announcement") { NoticeCard(s.banner) }
        item("segments") {
            Row(Modifier.fillMaxWidth().background(SurfaceShade,RoundedCornerShape(15.dp)).padding(4.dp)) {
                listOf("Mới nhất","Của mình").forEachIndexed { n,t ->
                    val active=(n==1)==s.mine
                    val bg by animateColorAsState(if(active) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent,label="Bảng ảnh")
                    Box(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(bg).clickable {s.mine=n==1}
                        .semantics {selected=active; role=Role.Tab}.heightIn(min=40.dp),contentAlignment=Alignment.Center) {
                        Text(t,fontWeight=if(active) FontWeight.Bold else FontWeight.Medium,fontSize=14.sp,color=if(active) PageText else Muted)
                    }
                }
            }
        }
        if(page.loaded && page.items.isEmpty() && key !in s.loading && s.errors[key]==null) item {
            Empty(Icons.Rounded.PhotoLibrary,"Chưa có khoảnh khắc","Thử chụp một tấm để mở đầu ngày mới nhé.")
            Primary("Mở camera") {s.switch(Tab.CAMERA)}
        }
        items(page.items,key={ "photo-"+it.id }) { MomentRow(s,it) }
        item { Loading(s,key) }
        if(page.cursor!=null && key !in s.loading) item { Primary("Xem thêm ảnh",primary=false) { s.refresh(key,true) } }
    }
}
@OptIn(ExperimentalFoundationApi::class)
@Composable internal fun MomentRow(s:MobileState,m:Moment) {
    val person=s.person(m.author.id,m.author); val own=person.id==s.user?.id
    val liked=m.id in s.liked
    val haptic=LocalHapticFeedback.current
    var pulse by remember { mutableStateOf(false) }
    LaunchedEffect(pulse) { if(pulse) {delay(550); pulse=false} }
    fun react() { if (!own && !liked && !s.writing) { haptic.performHapticFeedback(HapticFeedbackType.LongPress); pulse=true; s.react(m) } }
    Column(Modifier.fillMaxWidth().padding(bottom=8.dp),verticalArrangement=Arrangement.spacedBy(11.dp)) {
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).clickable(enabled=person.id.isNotBlank()) {
                if(own) s.switch(Tab.PROFILE) else s.push(Panel.History(person))
            },horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically) {
                Avatar(person,46.dp)
                Column { Text(if(own) "Bạn" else person.name,fontWeight=FontWeight.Bold,maxLines=2,overflow=TextOverflow.Ellipsis);Text(relative(m.date),color=Muted,fontSize=13.sp) }
            }
            Action(Icons.Rounded.OpenInFull,"Xem toàn màn hình") { s.push(Panel.ViewPhoto(m)) }
        }
        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(30.dp)).combinedClickable(
            onClick={s.push(Panel.ViewPhoto(m))},onDoubleClick={react()},onClickLabel="Xem ảnh",role=Role.Button),contentAlignment=Alignment.Center) {
            Photo(s,m,Modifier.fillMaxSize())
            androidx.compose.animation.AnimatedVisibility(visible=pulse,enter=scaleIn(spring(dampingRatio=.54f))+fadeIn(),exit=fadeOut()+scaleOut()) {
                Icon(Icons.Rounded.Favorite,null,Modifier.size(96.dp),tint=Pink)
            }
        }
        if(m.caption.isNotBlank()) Text(m.caption,Modifier.padding(horizontal=4.dp),fontWeight=FontWeight.Medium)
        if(!own && person.id.isNotBlank()) Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clip(CircleShape).background(SurfaceShade).clickable { s.openChat(person,reply=m) }.heightIn(min=48.dp).padding(horizontal=16.dp),verticalAlignment=Alignment.CenterVertically) {
                Icon(Icons.AutoMirrored.Rounded.Reply,null,tint=Muted,modifier=Modifier.size(19.dp));Text("Trả lời",Modifier.weight(1f).padding(start=8.dp),fontWeight=FontWeight.Medium,color=Muted,fontSize=14.sp)
                Icon(Icons.AutoMirrored.Rounded.Send,null,tint=Muted,modifier=Modifier.size(19.dp))
            }
            Action(if(liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,if(liked) "Đã thả tim" else "Thả tim",enabled=!s.writing,tint=if(liked) Pink else PageText) { react() }
        }
    }
}

internal fun LazyListScope.grid(s:MobileState,images:List<Moment>) {
    items(images.chunked(3)) { row ->
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            for(m in row) Photo(s,m,Modifier.weight(1f).aspectRatio(1f).clip(RoundedCornerShape(17.dp)).clickable(role=Role.Button) { s.push(Panel.ViewPhoto(m)) })
            repeat(3-row.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}
@Composable internal fun Viewer(s:MobileState,m:Moment) {
    val context=LocalContext.current; val scope=rememberCoroutineScope()
    var sharing by remember { mutableStateOf(false) }
    var scale by remember { mutableFloatStateOf(1f) }; var offset by remember { mutableStateOf(Offset.Zero) }
    val video=https(m.video)
    Column(Modifier.fillMaxSize().background(PageColor),horizontalAlignment=Alignment.CenterHorizontally) {
        Toolbar(s,s.person(m.author.id,m.author).name) {
            if(video==null) Action(Icons.Rounded.Share,"Chia sẻ ảnh",enabled=!sharing) {
                sharing=true; val local=s.localPhotos[m.id]
                scope.launch {
                    try { sharePhoto(context,m,local) }
                    catch(e:Exception) { if(e !is CancellationException) s.notice="Chưa tải được ảnh để chia sẻ." }
                    finally {sharing=false}
                }
            } else Spacer(Modifier.size(48.dp))
        }
        Box(Modifier.fillMaxWidth().weight(1f),contentAlignment=Alignment.Center) {
            if(video!=null) Player(video) else BoxWithConstraints(Modifier.aspectRatio(1f).clipToBounds()) {
                val radius=constraints.maxWidth/2f
                val transform=rememberTransformableState { zoom,pan,_ ->
                    scale=(scale*zoom).coerceIn(1f,4f)
                    val edge=(scale-1)*radius
                    offset=Offset((offset.x+pan.x).coerceIn(-edge,edge),(offset.y+pan.y).coerceIn(-edge,edge))
                }
                Photo(s,m,Modifier.fillMaxSize().transformable(transform).pointerInput(Unit) {detectTapGestures(onDoubleTap={scale=if(scale>1f) 1f else 2f;offset=Offset.Zero})}
                    .graphicsLayer { scaleX=scale; scaleY=scale; translationX=offset.x; translationY=offset.y })
            }
            if(sharing) Progress()
        }
        if(m.caption.isNotEmpty()) Text(m.caption,Modifier.padding(14.dp),maxLines=4,overflow=TextOverflow.Ellipsis,textAlign=TextAlign.Center)
        Text(relative(m.date),Modifier.padding(bottom=18.dp),fontSize=14.sp,color=Muted)
    }
}
@Composable private fun Player(url:String) {
    val ctx=LocalContext.current; var failed by remember {mutableStateOf(false)}
    val view=remember(url) { VideoView(ctx).apply {
        setMediaController(MediaController(ctx).also { it.setAnchorView(this) });setOnErrorListener {_,_,_-> failed=true;true }
        setVideoURI(Uri.parse(url))
    } }
    LifecycleResumeEffect(view) {view.start(); onPauseOrDispose { view.pause() } }
    DisposableEffect(view) { onDispose {view.stopPlayback()} }
    if(failed) Hint("Video chưa phát được.",warning=true) else AndroidView(factory={view},modifier=Modifier.fillMaxSize())
}
private suspend fun sharePhoto(ctx:Context,m:Moment,local:Bitmap?) {
    val bitmap=withContext(Dispatchers.IO) {
        local ?: if(m.art!=0) BitmapFactory.decodeResource(ctx.resources,m.art) else {
            val result=ctx.imageLoader.execute(imageRequest(ctx,https(m.image) ?: error("empty")).newBuilder().allowHardware(false).build())
            result.drawable?.toBitmap() ?: error("decode")
        }
    }
    shareBitmap(ctx,bitmap)
}
internal suspend fun shareBitmap(ctx:Context,bitmap:Bitmap) {
    val uri=withContext(Dispatchers.IO) {
        val dir=File(ctx.cacheDir,"shared_pictures").apply {mkdirs()}
        dir.listFiles()?.filter {it.lastModified()<System.currentTimeMillis()-3600000}?.forEach { it.delete() }
        val photo=File(dir,"QMST-"+UUID.randomUUID()+".jpg")
        photo.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.JPEG,94,it)) }
        FileProvider.getUriForFile(ctx,ctx.packageName+".photos",photo)
    }
    val send=Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData=ClipData.newUri(ctx.contentResolver,"Khoảnh khắc",uri)
    ctx.startActivity(Intent.createChooser(send,"Chia sẻ ảnh"))
}
