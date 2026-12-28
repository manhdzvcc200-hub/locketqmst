package app.locketqmst.mobile

import android.content.Context
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import coil.compose.AsyncImage
import coil.ImageLoader
import coil.size.Precision
import coil.size.Scale
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

internal data class StoryPhoto(val id:String,val source:Any,val label:String)
private data class Draft(val photos:List<StoryPhoto>,val title:String,val theme:StoryTheme)
private data class Preview(val draft:Draft,val image:Bitmap)

internal fun storyPhotos(owner:String, items:List<Moment>, demo:Boolean, local:Map<String,Bitmap>):List<StoryPhoto> {
    if (owner.isBlank()) return emptyList()
    return items.mapNotNull { m ->
        if (m.author.id!=owner || m.id.isBlank() || m.video.isNotBlank()) return@mapNotNull null
        val source:Any? = if(demo) local[m.id] ?: m.art.takeIf { it!=0 } else https(m.image)
        StoryPhoto(m.id,source ?: return@mapNotNull null,m.caption.ifBlank { "Ảnh của bạn" })
    }.distinctBy { it.id }
}

internal fun toggleStory(ids:List<String>, id:String):List<String> = when {
    id in ids -> ids-id
    ids.size < 4 -> ids+id
    else -> ids
}

private suspend fun decodeStoryPhoto(ctx:Context,photo:StoryPhoto,loader:ImageLoader):Bitmap = withContext(Dispatchers.IO) {
    if (photo.source is Bitmap) return@withContext photo.source
    val request=imageRequest(ctx,photo.source,1440).newBuilder().scale(Scale.FIT)
        .precision(Precision.EXACT).allowHardware(false).crossfade(false).build()
    val result=loader.execute(request)
    ensureActive()
    (result.drawable as? BitmapDrawable)?.bitmap ?: error("Không mở được ảnh này.")
}

@Composable internal fun StoryEditor(s:MobileState, recap:Boolean=false, close:()->Unit) {
    val owner=remember { s.user?.id.orEmpty() }
    val session=remember { s.session }
    fun active()=owner.isNotBlank() && s.user?.id==owner && s.session==session && !s.authBusy &&
        (!recap || s.demo || s.profileAccess.valid())
    if (!active()) { LaunchedEffect(Unit) { close() }; return }
    val ctx=LocalContext.current
    val loader=LocalSessionImages.current.loader
    val scope=rememberCoroutineScope()
    val photos=storyPhotos(owner,s.history.items,s.demo,s.localPhotos)
    var ids by remember { mutableStateOf<List<String>?>(null) }
    var title by remember { mutableStateOf("") }
    var theme by remember { mutableStateOf(StoryTheme.SUN) }
    var retry by remember { mutableIntStateOf(0) }
    var problem by remember { mutableStateOf("") }
    var sharing by remember { mutableStateOf(false) }
    var shareError by remember { mutableStateOf("") }
    var preview by remember { mutableStateOf<Preview?>(null) }
    val frames=remember { mutableStateMapOf<StoryPhoto,Bitmap>() }
    val renderer=remember { Mutex() }
    val picked=ids?.mapNotNull { id -> photos.firstOrNull { it.id==id } } ?: photos.take(if(recap) 4 else 1)
    val draft=Draft(picked,title.trim(),theme)
    val ready=picked.isNotEmpty() && picked.all { it in frames }
    val exact=preview?.takeIf { ready && it.draft==draft && problem.isEmpty() }
    LaunchedEffect(session) { if(active()) s.load("history") }
    LaunchedEffect(photos) {
        if (ids!=null || photos.isNotEmpty()) ids=picked.map { it.id }
    }
    // Theme and text edits only redraw the selected frames. No new network request.
    LaunchedEffect(picked,retry) {
        problem=""
        if(preview?.draft?.photos!=picked) preview=null
        frames.keys.toList().filterNot { it in picked }.forEach { frames.remove(it) }
        try {
            for (photo in picked) if(photo !in frames) {
                val bitmap=decodeStoryPhoto(ctx.applicationContext,photo,loader)
                ensureActive()
                if (!active()) return@LaunchedEffect
                frames[photo]=bitmap
            }
        } catch(e:CancellationException) { throw e }
        catch(_:Exception) { problem="Chưa tải được ảnh đã chọn. Bạn có thể chọn ảnh khác." }
    }
    LaunchedEffect(draft,ready,retry) {
        shareError=""
        if (!ready) return@LaunchedEffect
        problem=""
        val sources=picked.map { frames.getValue(it) }
        delay(140)
        try {
            var index=0
            do {
                val rendered=renderer.withLock { withContext(Dispatchers.Default) {
                    StoryRenderer.render(if(recap) listOf(sources[index]) else sources,draft.title,draft.theme)
                } }
                if(!active()) return@LaunchedEffect
                preview=Preview(draft,rendered)
                if(!recap || sources.size==1) break
                index=(index+1)%sources.size
                delay(RecapVideo.SECONDS_PER_PHOTO*1_000L)
            } while(isActive)
        } catch(e:CancellationException) { throw e }
        catch(_:Exception) { problem="Chưa ghép được ảnh. Hãy thử lại." }
    }
    Dialog(onDismissRequest=close,properties=DialogProperties(usePlatformDefaultWidth=false,decorFitsSystemWindows=false)) {
        SystemBarContrast((LocalView.current.parent as? DialogWindowProvider)?.window)
        val focus=LocalFocusManager.current
        val height=(LocalConfiguration.current.screenHeightDp.dp*.38f).coerceIn(220.dp,430.dp)
        Box(Modifier.fillMaxSize().background(PageColor).safeDrawingPadding().imePadding(),contentAlignment=Alignment.TopCenter) {
            Column(Modifier.widthIn(max=580.dp).fillMaxSize().padding(horizontal=18.dp)) {
                Row(Modifier.fillMaxWidth().padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically) {
                    Text(if(recap) "Recap " else "Story ",fontSize=23.sp,fontWeight=FontWeight.Black)
                    Text("QMST",color=Honey,fontSize=23.sp,fontWeight=FontWeight.Black,modifier=Modifier.weight(1f))
                    Action(Icons.Rounded.Close,if(recap) "Đóng Recap" else "Đóng Story QMST",click=close)
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(),contentPadding=PaddingValues(vertical=10.dp),verticalArrangement=Arrangement.spacedBy(14.dp)) {
                    item {
                        val visible=preview?.takeIf { it.draft.photos==picked }
                        Box(Modifier.fillMaxWidth().height(height).background(Brush.radialGradient(listOf(theme.swatch.copy(alpha=.17f),Color.Transparent))),contentAlignment=Alignment.Center) {
                            when {
                                problem.isNotEmpty() -> Column(horizontalAlignment=Alignment.CenterHorizontally) {
                                    Hint(problem,center=true,warning=true); TextButton(onClick={retry++}) { Text("Thử lại") }
                                }
                                visible!=null -> Image(visible.image.asImageBitmap(),(if(recap) "Xem trước Recap, " else "Xem trước Story, ")+theme.title,Modifier.fillMaxHeight().aspectRatio(9f/16f).shadow(10.dp))
                                picked.isEmpty() && "history" !in s.loading -> if (photos.isEmpty())
                                    Empty(Icons.Rounded.Image,"Chưa có ảnh phù hợp","Chỉ ảnh bạn đã đăng mới xuất hiện ở đây.")
                                else Hint("Chọn từ 1 đến 4 ảnh bên dưới.",center=true)
                                else -> Progress()
                            }
                        }
                    }
                    item {
                        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                            for(choice in StoryTheme.values()) {
                                val on=choice==theme; val color=choice.swatch
                                Row(Modifier.weight(1f).clip(CircleShape).background(if(on) color.copy(alpha=.17f) else SurfaceShade)
                                    .border(1.5.dp,if(on) color else Color.Transparent,CircleShape).clickable(enabled=!sharing,role=Role.RadioButton) {
                                        focus.clearFocus(); theme=choice
                                    }.heightIn(min=48.dp).semantics { selected=on },verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.Center) {
                                    Box(Modifier.size(19.dp).background(color,CircleShape),contentAlignment=Alignment.Center) {
                                        if(on) Icon(Icons.Rounded.Check,null,Modifier.size(14.dp),tint=Ink)
                                    }
                                    Text(choice.title,Modifier.padding(start=6.dp),fontWeight=FontWeight.Bold,fontSize=14.sp)
                                }
                            }
                        }
                    }
                    item {
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                            Head("Chọn ảnh"); Text(picked.size.toString()+"/4",color=Honey,fontWeight=FontWeight.Bold)
                        }
                        Spacer(Modifier.height(8.dp))
                        LazyRow(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                            items(photos,key={it.id}) { photo ->
                                val index=picked.indexOf(photo)
                                StoryTile(photo,index,frames[photo],!sharing && (index>=0 || picked.size<4)) {
                                    focus.clearFocus(); ids=toggleStory(picked.map { it.id },photo.id)
                                }
                            }
                            if(s.history.cursor!=null && "history" !in s.loading && s.errors["history"]==null) item {
                                TextButton(onClick={s.refresh("history",true)},modifier=Modifier.height(72.dp)) { Text("Xem thêm") }
                            }
                        }
                        if (s.errors["history"]!=null) {
                            Hint(s.errors["history"].orEmpty(),warning=true)
                            TextButton(onClick={s.refresh("history",s.history.cursor!=null)}) { Text("Tải lại ảnh") }
                        } else if ("history" in s.loading) LinearProgressIndicator(Modifier.fillMaxWidth())
                        else if (recap && photos.isNotEmpty()) {
                            Spacer(Modifier.height(8.dp))
                            Hint("Video MP4 không tiếng · "+picked.size*RecapVideo.SECONDS_PER_PHOTO+" giây. Ảnh hiện theo thứ tự bạn chọn, mỗi ảnh 2 giây.")
                        } else if (photos.size>1) {
                            Spacer(Modifier.height(8.dp))
                            Hint(if(picked.size==4) "Bỏ chọn một ảnh để thay ảnh khác." else "Story ghép ảnh theo thứ tự bạn chọn.")
                        }
                    }
                    item {
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                            Head("Tiêu đề"); Hint(title.codePointCount(0,title.length).toString()+"/32")
                        }
                        Spacer(Modifier.height(8.dp))
                        Field(title,{title=it.replace('\n',' ').replace('\r',' ').takeCodePoints(32)},"Ngày của mình",enabled=!sharing,
                            keyboard=KeyboardOptions(imeAction=ImeAction.Done),actions=KeyboardActions(onDone={focus.clearFocus()}))
                    }
                }
                Hint(shareError,warning=true)
                Primary(if(recap) "Chia sẻ video" else "Chia sẻ ảnh",enabled=exact!=null,busy=sharing,icon=Icons.Rounded.Share) {
                    if(exact!=null && !sharing && active()) {
                        focus.clearFocus(); sharing=true; shareError=""
                        scope.launch {
                            fun valid()=active() && storyPhotos(owner,s.history.items,s.demo,s.localPhotos).containsAll(picked)
                            try {
                                if(!valid()) return@launch
                                if(recap) RecapVideo.share(ctx,picked.map { frames.getValue(it) },draft.title,draft.theme,::valid)
                                else shareBitmap(ctx,exact.image)
                            }
                            catch(e:CancellationException) { throw e }
                            catch(_:Exception) { shareError=if(recap) "Chưa thể chia sẻ video. Hãy thử lại." else "Chưa thể chia sẻ ảnh. Hãy thử lại." }
                            finally { sharing=false }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }
}

private val StoryTheme.swatch:Color get()=when(this) {
    StoryTheme.SUN -> Sun
    StoryTheme.NIGHT -> Color(0xff99adff)
    StoryTheme.ROSE -> Color(0xffff9ec2)
}

@Composable private fun StoryTile(photo:StoryPhoto,index:Int,bitmap:Bitmap?,enabled:Boolean,click:()->Unit) {
    val ctx=LocalContext.current
    val shape=RoundedCornerShape(16.dp)
    Box(Modifier.size(72.dp).clip(shape).background(SurfaceShade).alpha(if(enabled) 1f else .55f)
        .border(if(index>=0) 3.dp else 1.dp,if(index>=0) Honey else PageText.copy(.14f),shape)
        .clickable(enabled=enabled,role=Role.Checkbox,onClick=click).semantics {
            selected=index>=0; contentDescription=photo.label + if(index>=0) ", ảnh số "+(index+1) else ""
        }) {
        if (bitmap!=null) Image(bitmap.asImageBitmap(),null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
        else if (index<0) AsyncImage(remember(photo) { imageRequest(ctx,photo.source,216) },null,LocalSessionImages.current.loader,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
        if(index>=0) Box(Modifier.align(Alignment.TopEnd).padding(5.dp).size(23.dp).background(Sun,CircleShape),contentAlignment=Alignment.Center) {
            Text((index+1).toString(),color=Ink,fontWeight=FontWeight.Bold,fontSize=13.sp)
        }
    }
}
