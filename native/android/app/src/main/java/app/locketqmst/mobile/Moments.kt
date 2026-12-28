package app.locketqmst.mobile

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import kotlinx.coroutines.flow.first
import kotlin.math.abs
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
import coil.ImageLoader
import coil.request.CachePolicy
import coil.request.ImageRequest
import java.io.File
import java.util.UUID

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun Screen(s:MobileState,tab:Tab,list:LazyListState=rememberLazyListState(),content:LazyListScope.()->Unit) {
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
    PullToRefreshBox(isRefreshing=active in s.loading && active !in s.appending,onRefresh={s.visit(tab,true)},modifier=Modifier.fillMaxSize()) {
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
        else https(person.avatar)?.let { url -> AsyncImage(remember(url) { imageRequest(ctx,url,240) },null,LocalSessionImages.current.loader,Modifier.fillMaxSize(),contentScale=ContentScale.Crop) }
    }
}
@Composable internal fun Photo(s:MobileState,m:Moment,modifier:Modifier=Modifier,thumbnail:Boolean=false) {
    var attempt by remember(m.id) { mutableIntStateOf(0) }
    val context = LocalContext.current
    val source:Any?=s.localPhotos[m.id] ?: m.art.takeIf { it!=0 } ?: https(m.image)
    Box(modifier.background(SurfaceShade),contentAlignment=Alignment.Center) {
        if(source!=null) key(attempt) {
            val req=remember(source) { imageRequest(context,source) }
            val image=rememberAsyncImagePainter(req,LocalSessionImages.current.loader,contentScale=ContentScale.Crop)
            Image(image,if(thumbnail) null else m.caption.ifBlank { "Ảnh của "+m.author.name },Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
            if(image.state is AsyncImagePainter.State.Error) Action(Icons.Rounded.Refresh,"Tải lại ảnh") { attempt++ }
            else if(image.state is AsyncImagePainter.State.Loading) Progress()
        } else Icon(Icons.Rounded.Image,"Ảnh chưa sẵn sàng",tint=Muted)
        if(https(m.video)!=null) {
            val badge = if(thumbnail) Modifier.align(Alignment.TopEnd).padding(6.dp).size(26.dp) else Modifier.size(52.dp)
            Box(badge.background(Color.Black.copy(.58f),CircleShape),contentAlignment=Alignment.Center) {
                Icon(Icons.Rounded.PlayArrow,"Video",Modifier.size(if(thumbnail) 18.dp else 32.dp),tint=Color.White)
            }
        }
    }
}
@Composable internal fun Timeline(s:MobileState) {
    val key=if(s.mine) "history" else "feed"
    val page=if(s.mine) s.history else s.feed
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val first = if (s.banner.isBlank()) 2 else 3
    val browse = s.browse
    val visible = visibleMoments(s, page.items)
    // Search and gallery viewers use a fixed list. A null source keeps Viewer
    // from switching back to the full timeline or silently fetching another page.
    val source = key.takeIf { browse.autoPage }
    val viewer = (s.panels.firstOrNull() as? Panel.ViewPhoto)?.takeIf { it.source == key || it.photos === visible }
    BackHandler(enabled = browse.filter != null && s.tab == Tab.HOME && s.panels.isEmpty()) {
        s.browse = browse.copy(filter = null)
        list.requestScrollToItem(0)
    }
    LaunchedEffect(key, page.loaded, page.items.size, first, browse.autoPage) {
        if (!browse.autoPage || !page.loaded || !s.hasMore(key)) return@LaunchedEffect
        val threshold = first + (page.items.size - 3).coerceAtLeast(0)
        if (page.items.isNotEmpty()) snapshotFlow {
            (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1) >= threshold
        }.first { it }
        if (s.tab == Tab.HOME && s.browse.autoPage && s.errors[key] == null) s.refresh(key, true)
    }
    LaunchedEffect(viewer, visible, first) {
        if (viewer == null) return@LaunchedEffect
        var previous = viewer.moment.id
        snapshotFlow { viewer.selected }.collect { selected ->
            if (previous == selected) return@collect
            previous = selected
            val index = visible.indexOfFirst { it.id == selected }
            if (index < 0) return@collect
            val row = first + if (browse.grid) index / 3 else index
            if (browse.grid && list.layoutInfo.visibleItemsInfo.any { it.index == row }) return@collect
            list.scrollToItem(row)
        }
    }
    Screen(s,Tab.HOME,list) {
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
        item("segments") { TimelineTools(s, visible.size, page.items.size) }
        if (page.loaded && visible.isEmpty() && page.items.isNotEmpty() && browse.filter?.active == true) item {
            Empty(Icons.Rounded.SearchOff, "Không có kết quả", "Thử tên, lời nhắn khác hoặc xóa bộ lọc để xem lại các ảnh đã tải.")
        } else if(page.loaded && page.items.isEmpty() && !s.hasMore(key) && key !in s.loading && s.errors[key]==null) item {
            Empty(Icons.Rounded.PhotoLibrary,"Chưa có khoảnh khắc","Thử chụp một tấm để mở đầu ngày mới nhé.")
            Primary("Mở camera") {s.switch(Tab.CAMERA)}
        }
        if (browse.grid) grid(s, visible)
        else itemsIndexed(visible,key={ _,m -> "photo-"+m.id }) { index,m ->
            MomentRow(s,m,photos=visible,source=source) { step ->
                val target = index + step
                if (target in visible.indices) scope.launch { list.animateScrollToItem(first + target) }
                else if (target == visible.size && source != null && s.hasMore(key)) s.refresh(key,true)
            }
        }
        item {
            if (key in s.failedAppend) {
                Hint(s.errors[key].orEmpty(), warning=true)
                Primary("Thử tải tiếp", primary=false) { s.refresh(key,true) }
            } else Loading(s,key)
        }
        if(s.hasMore(key) && key !in s.loading && s.errors[key] == null) item {
            Primary("Xem thêm ảnh",primary=false) { s.refresh(key,true) }
        }
    }
}
@OptIn(ExperimentalFoundationApi::class)
@Composable internal fun MomentRow(s:MobileState,m:Moment,photos:List<Moment> = listOf(m), source:String? = null,
    swipe: ((Int) -> Unit)? = null) {
    fun open() = s.push(Panel.ViewPhoto(m, photos, source))
    val onSwipe by rememberUpdatedState(swipe)
    val gesture = if (swipe == null) Modifier else Modifier.pointerInput(m.id) {
        var distance = 0f
        detectHorizontalDragGestures(onDragStart = { distance = 0f }, onDragEnd = {
            if (abs(distance) >= 40.dp.toPx()) onSwipe?.invoke(if (distance < 0) 1 else -1)
        }) { change, dx -> change.consume(); distance += dx }
    }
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
            Action(Icons.Rounded.OpenInFull,"Xem toàn màn hình") { open() }
        }
        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(30.dp)).then(gesture).combinedClickable(
            onClick={open()},onDoubleClick={react()},onClickLabel="Xem ảnh",role=Role.Button),contentAlignment=Alignment.Center) {
            Photo(s,m,Modifier.fillMaxSize())
            androidx.compose.animation.AnimatedVisibility(visible=pulse,enter=scaleIn(spring(dampingRatio=.54f))+fadeIn(),exit=fadeOut()+scaleOut()) {
                Icon(Icons.Rounded.Favorite,null,Modifier.size(96.dp),tint=Pink)
            }
        }
        if(m.caption.isNotBlank()) Text(m.caption,Modifier.padding(horizontal=4.dp),fontWeight=FontWeight.Medium)
        if(own) PhotoActivityButton(s, m)
        else if(person.id.isNotBlank()) Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clip(CircleShape).background(SurfaceShade).clickable { s.openChat(person,reply=m) }.heightIn(min=48.dp).padding(horizontal=16.dp),verticalAlignment=Alignment.CenterVertically) {
                Icon(Icons.AutoMirrored.Rounded.Reply,null,tint=Muted,modifier=Modifier.size(19.dp));Text("Trả lời",Modifier.weight(1f).padding(start=8.dp),fontWeight=FontWeight.Medium,color=Muted,fontSize=14.sp)
                Icon(Icons.AutoMirrored.Rounded.Send,null,tint=Muted,modifier=Modifier.size(19.dp))
            }
            Action(if(liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,if(liked) "Đã thả tim" else "Thả tim",enabled=!s.writing,tint=if(liked) Pink else PageText) { react() }
        }
    }
}

internal fun LazyListScope.grid(s:MobileState,images:List<Moment>) {
    items(images.chunked(3), key = { "grid-" + it.first().id }) { row ->
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            for (m in row) key(m.id) {
                val name = if (s.user?.id == m.author.id) "Bạn" else s.person(m.author.id, m.author).name
                val label = listOf(name, m.caption, relative(m.date)).filter { it.isNotBlank() }.joinToString(", ")
                Photo(s,m,Modifier.weight(1f).aspectRatio(1f).clip(RoundedCornerShape(17.dp))
                    .semantics { contentDescription = label }
                    .clickable(role=Role.Button,onClickLabel="Xem toàn màn hình") { s.push(Panel.ViewPhoto(m,images)) },thumbnail=true)
            }
            repeat(3-row.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}
@OptIn(ExperimentalFoundationApi::class)
@Composable internal fun Viewer(s:MobileState, route:Panel.ViewPhoto) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val loader = LocalSessionImages.current.loader
    val source = route.source
    val live = when(source) { "feed" -> s.feed.items; "history" -> s.history.items; else -> route.photos }
    val photos = remember(live,route) { live.takeIf { rows -> rows.any { it.id == route.moment.id } } ?: route.photos }
    val initial = remember(route) { photos.indexOfFirst { it.id == route.selected }.coerceAtLeast(0) }
    val pager = rememberPagerState(initialPage=initial) { photos.size }
    val index = pager.currentPage.coerceIn(photos.indices)
    val m = photos[index]
    var sharing by remember { mutableStateOf(false) }
    var zoomed by remember(m.id) { mutableStateOf(false) }
    val hasMore = source != null && s.hasMore(source)
    val pending = source in s.loading
    val failed = source in s.failedAppend
    LaunchedEffect(pager.settledPage,photos.size) {
        val selected = pager.settledPage.coerceIn(photos.indices)
        route.selected = photos[selected].id
        if (source != null && hasMore && !failed && selected >= photos.size - 3) s.refresh(source,true)
    }
    fun move(step:Int) {
        val next = index + step
        if (next in photos.indices) scope.launch { pager.animateScrollToPage(next) }
        else if (next == photos.size && hasMore && source != null) s.refresh(source,true)
    }
    Column(Modifier.fillMaxSize().background(PageColor),horizontalAlignment=Alignment.CenterHorizontally) {
        Toolbar(s,s.person(m.author.id,m.author).name) {
            if(https(m.video)==null) Action(Icons.Rounded.Share,"Chia sẻ ảnh",enabled=!sharing) {
                sharing=true; val local=s.localPhotos[m.id]
                scope.launch {
                    try { sharePhoto(context,m,local,loader) }
                    catch(e:Exception) { if(e !is CancellationException) s.notice="Chưa tải được ảnh để chia sẻ." }
                    finally {sharing=false}
                }
            } else Spacer(Modifier.size(48.dp))
        }
        val vertical = if (zoomed) Modifier else Modifier.pointerInput(m.id, photos.size) {
            var distance = 0f
            detectVerticalDragGestures(onDragStart = { distance = 0f }, onDragEnd = {
                if (abs(distance) >= 44.dp.toPx()) move(if (distance < 0) 1 else -1)
            }) { change, dy -> change.consume(); distance += dy }
        }
        Box(Modifier.fillMaxWidth().weight(1f).then(vertical),contentAlignment=Alignment.Center) {
            HorizontalPager(state=pager, modifier=Modifier.fillMaxSize(), key={ photos[it].id }, userScrollEnabled=!zoomed) { i ->
                val photo = photos[i]
                val video = https(photo.video)
                Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {
                    if (video != null && i == pager.settledPage) Player(video)
                    else if (i != index) Photo(s,photo,Modifier.aspectRatio(1f))
                    else ZoomPhoto(s,photo) { zoomed = it }
                }
            }
            if(sharing) Progress()
        }
        if(m.caption.isNotEmpty()) Text(m.caption,Modifier.padding(10.dp),maxLines=3,overflow=TextOverflow.Ellipsis,textAlign=TextAlign.Center)
        key(m.id) { PhotoActivityButton(s, m) }
        Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),verticalAlignment=Alignment.CenterVertically) {
            val navigable = photos.size > 1 || hasMore
            if (navigable) Action(Icons.Rounded.ChevronLeft,"Ảnh trước",enabled=index>0) { move(-1) }
            Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally) {
                Text(relative(m.date),fontSize=14.sp,color=Muted)
                if (navigable) Hint((index+1).toString()+" / "+photos.size+(if(hasMore) "+" else ""))
            }
            if (index == photos.lastIndex && pending) Progress()
            else if (navigable) {
                val retry = index == photos.lastIndex && failed
                Action(if (retry) Icons.Rounded.Refresh else Icons.Rounded.ChevronRight,
                    if (retry) "Thử tải tiếp" else "Ảnh tiếp theo",enabled=index<photos.lastIndex || hasMore) { move(1) }
            }
        }
        if (failed && source != null && index == photos.lastIndex) Hint(s.errors[source].orEmpty(), warning=true)
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable private fun ZoomPhoto(s:MobileState, m:Moment, onZoom:(Boolean)->Unit) {
    var scale by remember(m.id) { mutableFloatStateOf(1f) }
    var offset by remember(m.id) { mutableStateOf(Offset.Zero) }
    BoxWithConstraints(Modifier.aspectRatio(1f).clipToBounds()) {
        val radius=constraints.maxWidth/2f
        val transform=rememberTransformableState { zoom,pan,_ ->
            scale=(scale*zoom).coerceIn(1f,4f)
            val edge=(scale-1)*radius
            offset=Offset((offset.x+pan.x).coerceIn(-edge,edge),(offset.y+pan.y).coerceIn(-edge,edge))
            onZoom(scale>1f)
        }
        Photo(s,m,Modifier.fillMaxSize().transformable(transform,canPan={scale>1f})
            .pointerInput(m.id) { detectTapGestures(onDoubleTap={
                scale=if(scale>1f) 1f else 2f;offset=Offset.Zero;onZoom(scale>1f)
            }) }.graphicsLayer { scaleX=scale; scaleY=scale; translationX=offset.x; translationY=offset.y })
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
private suspend fun sharePhoto(ctx:Context,m:Moment,local:Bitmap?,loader:ImageLoader) {
    val bitmap=withContext(Dispatchers.IO) {
        local ?: if(m.art!=0) BitmapFactory.decodeResource(ctx.resources,m.art) else {
            val result=loader.execute(imageRequest(ctx,https(m.image) ?: error("empty")).newBuilder().allowHardware(false).build())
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
