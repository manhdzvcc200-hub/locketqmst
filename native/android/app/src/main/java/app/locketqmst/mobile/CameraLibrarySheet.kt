package app.locketqmst.mobile

import android.content.Context
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.*
import kotlinx.coroutines.*

private fun String.asColor()=Color(android.graphics.Color.parseColor(this))
@Composable internal fun CameraOption(label:String,icon:ImageVector,modifier:Modifier,active:Boolean,enabled:Boolean,click:()->Unit) {
    val shape=RoundedCornerShape(16.dp)
    Row(modifier.clip(shape).background(if(active) MaterialTheme.colorScheme.primaryContainer else ProfileControl)
        .border(1.dp,if(active) Honey.copy(.32f) else PageText.copy(.10f),shape).clickable(role=Role.Button,enabled=enabled,onClick=click)
        .heightIn(min=48.dp).padding(vertical=6.dp,horizontal=5.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp,Alignment.CenterHorizontally)) {
        Icon(icon,null,Modifier.size(19.dp),tint=Honey)
        Text(label,color=if(active) Honey else PageText,fontSize=14.sp,lineHeight=18.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center)
    }
}
@Composable internal fun CaptionChip(preset:CaptionPreset,text:String,modifier:Modifier=Modifier) {
    val brush=remember(preset.colors) { Brush.verticalGradient(preset.colors.map { it.asColor() }) }
    Text(text,modifier.clip(RoundedCornerShape(22.dp)).background(brush).padding(horizontal=14.dp,vertical=8.dp),color=preset.textColor.asColor(),fontSize=15.sp,lineHeight=19.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center,maxLines=3,overflow=TextOverflow.Ellipsis)
}
@Composable private fun LibraryChoices(list:List<String>,active:String,choose:(String)->Unit) {
    LazyRow(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        items(list,key={it}) { name ->
            val picked=name==active
            Box(Modifier.heightIn(min=48.dp).clip(CircleShape).clickable(role=Role.RadioButton) {choose(name)}.semantics { selected=picked },contentAlignment=Alignment.Center) {
                Text(name,Modifier.background(if(picked) Sun else ProfileControl,CircleShape).padding(horizontal=14.dp,vertical=10.dp),color=if(picked) Ink else PageText,fontWeight=FontWeight.Bold,fontSize=14.sp)
            }
        }
    }
}
@Composable private fun CaptionTool(preset:CaptionPreset,s:MobileState,cancel:()->Unit,apply:(CaptionPreset,String)->Unit) {
    val tool=preset.tool
    var text by remember {mutableStateOf(if(tool=="color" || tool=="text") s.caption else "")}
    var other by remember {mutableStateOf("")}
    var choice by remember {mutableIntStateOf(if(tool=="review") 4 else 0)}
    var bg by remember {mutableStateOf(preset.colors.first())}; var ink by remember {mutableStateOf(preset.textColor)}
    val choices=when(tool) {"weather"->weatherOptions;"zodiac"->signOptions;"review"->(1..5).map {"$it/5"};else->emptyList()}
    val options=if(tool=="color" && bg.hexColor() && ink.hexColor()) preset.copy(colors=listOf(bg,bg),textColor=ink) else preset
    val label=preset.compose(text,other,choice,s.streak,s.partialStreak)?.takeIf {tool!="color" || bg.hexColor() && ink.hexColor()}
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(vertical=12.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
        TextButton(onClick=cancel) { Text("‹   Tất cả caption") }
        Head(preset.label)
        captionPrompts[tool]?.let { Field(text,{text=it.takeCodePoints(140)},it) }
        if(tool=="music" || tool=="quote") Field(other,{other=it.takeCodePoints(40)},if(tool=="music") "Nghệ sĩ (tùy chọn)" else "Tác giả (tùy chọn)")
        if(choices.isNotEmpty()) LibraryChoices(choices,choices[choice]) {choice=choices.indexOf(it)}
        if(tool=="color") {
            Hint("Màu nền và màu chữ · #RRGGBB")
            Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                Field(bg,{bg=it.take(7)},"Màu nền",Modifier.weight(1f));Field(ink,{ink=it.take(7)},"Màu chữ",Modifier.weight(1f))
            }
        }
        when(tool) {
            "music"->Hint("Chỉ hiển thị tên bài hát và nghệ sĩ.")
            "weather"->Hint("Nhập nhiệt độ từ −100 đến 70°C rồi chọn thời tiết.")
            "poll"->Hint("Bạn bè có thể trả lời bằng tin nhắn.")
            "location"->Hint("Nhập địa điểm bạn muốn chia sẻ.")
        }
        if(label!=null) CaptionChip(options,label,Modifier.align(Alignment.CenterHorizontally))
        else if(text.isNotBlank()) Hint("Kiểm tra nội dung và giới hạn 140 ký tự.",warning=true)
        Primary("Thêm vào ảnh",enabled=label!=null) {label?.let {apply(options,it)}}
    }
}
private const val FAVORITES="Yêu thích"
@Composable internal fun CameraLibrarySheet(s:MobileState,tool:CameraTool,close:()->Unit,select:(LoadedFrame?)->Unit) {
    val ctx=LocalContext.current
    val owner=remember {s.session};val scope=rememberCoroutineScope()
    val booth=tool==CameraTool.BOOTH;val caption=tool==CameraTool.CAPTION
    val canBrowse=owner==s.session && s.user!=null && (s.demo || s.mayFrame)
    val favoriteKey=if(caption || !canBrowse) null else favoriteFrameKey(s.user?.id,s.demo,booth)
    val preferences=remember(ctx) {ctx.getSharedPreferences("camera_favorites",Context.MODE_PRIVATE)}
    var favorites by remember(s.session,favoriteKey) {
        mutableStateOf(favoriteKey?.let { preferences.getStringSet(it,null)?.toSet() }.orEmpty())
    }
    val catalog=s.catalog;val images=s.frameImages
    var presets by remember {mutableStateOf(listOf<CaptionPreset>())}
    var frames by remember {mutableStateOf(listOf<CameraFrame>())}
    var edit by remember {mutableStateOf<CaptionPreset?>(null)}
    var query by remember {mutableStateOf("")};var group by remember {mutableStateOf("")}
    var busy by remember {mutableStateOf("")};var loading by remember {mutableStateOf(true)}
    var issue by remember {mutableStateOf("")};var retry by remember {mutableIntStateOf(0)}
    val state=rememberLazyListState();val focus=LocalFocusManager.current
    fun toggleFavorite(frame:CameraFrame) {
        if(favoriteKey==null || owner!=s.session || s.authBusy || (!s.demo && !s.mayFrame) || busy.isNotEmpty()) return
        favorites=favorites.toggledFrame(frame)
        preferences.edit().putStringSet(favoriteKey,favorites).apply()
    }
    fun use(item:CaptionPreset,body:String) {
        if(owner!=s.session || s.user==null) return
        if(!item.basic && !s.mayStyle) {edit=null;issue="Chọn lại caption phù hợp với tài khoản.";return}
        s.preset=item;s.caption=body;close()
    }
    fun pick(item:CameraFrame) {
        if(busy.isNotEmpty() || owner!=s.session) return
        if(!s.demo && !s.mayFrame) {issue="Khung ảnh dành cho Gold.";return}
        busy=item.key;issue=""
        scope.launch {
            try {
                val img=images.image(item,false)
                ensureActive()
                if(owner==s.session && (s.demo || s.mayFrame)) select(LoadedFrame(item,img))
            } catch(c:CancellationException) {throw c}
            catch(e:Exception) {issue="Chưa tải được khung này. Chạm lại để thử."}
            finally {busy=""}
        }
    }
    LaunchedEffect(retry,s.mayFrame,s.mayStyle) {
        issue="";loading=true
        try {
            catalog.readAssets(ctx.applicationContext)
            if(caption) {
                presets=catalog.captions.filter {it.basic || s.mayStyle}
                if(s.mayStyle) {
                    val raw=catalog.get("creative-content") {s.request("creative-content")}
                    val custom=raw.rows("captions").take(100).mapNotNull {CaptionPreset.read(it,true)}.distinctBy {it.id}
                    presets=custom+presets
                }
            } else {
                frames=if(s.demo) catalog.samples.filter { it.booth==booth } else emptyList()
                if(s.mayFrame) {
                    val endpoint=if(booth) "photobooth-library" else "frame-library"
                    val raw=catalog.get(endpoint) {s.request(endpoint)}
                    frames=raw.rows("frames").take(1000).mapNotNull {CameraFrame.read(it,booth)}.distinctBy {it.id}
                    if(!booth && s.mayStyle) {
                        val extras=catalog.get("creative-content") {s.request("creative-content")}
                        val custom=extras.rows("frames").take(100).mapNotNull {CameraFrame.community(it)}.distinctBy {it.id}
                        frames=(custom+frames).distinctBy {it.id}
                    }
                    if(frames.isEmpty()) issue="Chưa có khung để hiển thị."
                }
            }
        } catch(c:CancellationException) {throw c}
        catch(e:Exception) {
            if((e as? AppError)?.expired==true) s.handle(e)
            else issue=if(presets.isNotEmpty() || frames.isNotEmpty()) "Chưa tải được mẫu mới từ quản trị viên." else "Chưa tải được thư viện. Kiểm tra kết nối rồi thử lại."
        } finally {loading=false}
    }
    val groups=when {caption->presets.map {it.group}.distinct();booth->frames.map {it.slots.size}.distinct().sorted().map {"$it ô"};else->emptyList()}
    LaunchedEffect(query,group) {state.scrollToItem(0)}
    val search=query.searchKey()
    val visibleCaptions=remember(presets,group,search) { presets.filter { (group.isEmpty() || group==it.group) && (search.isEmpty() || search in (it.label+" "+it.group).searchKey()) } }
    val liked=remember(frames,favorites,canBrowse) { if(canBrowse) frames.favoriteFrames(favorites) else emptyList() }
    val savedTitle="$FAVORITES (${liked.size})"
    val visibleFrames=remember(frames,group,search,liked,canBrowse) {
        val source=when { !canBrowse->emptyList(); group==FAVORITES->liked; group.isEmpty()->frames; else->frames.filter {group==it.slots.size.toString()+" ô"} }
        if(search.isEmpty()) source else source.filter {search in (it.name+" "+it.category).searchKey()}
    }
    Dialog(onDismissRequest={if(edit!=null) edit=null else close()},properties=DialogProperties(usePlatformDefaultWidth=false,decorFitsSystemWindows=false)) {
        SystemBarContrast((LocalView.current.parent as? DialogWindowProvider)?.window)
        Box(Modifier.fillMaxSize().background(PageColor).safeDrawingPadding().imePadding(),contentAlignment=Alignment.TopCenter) {
            Column(Modifier.widthIn(max=580.dp).fillMaxSize().padding(horizontal=16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
                Row(Modifier.fillMaxWidth().padding(top=6.dp),verticalAlignment=Alignment.CenterVertically) {
                    Text(tool.label,Modifier.weight(1f),fontSize=23.sp,fontWeight=FontWeight.Black,color=PageText)
                    if(edit==null && (caption || canBrowse)) Text((if(caption) presets.size else frames.size).toString(),Modifier.padding(horizontal=12.dp),color=Honey,fontWeight=FontWeight.Bold)
                    Action(Icons.Rounded.Close,"Đóng thư viện",click=close)
                }
                val editor=edit
                if(editor!=null) { CaptionTool(editor,s,{edit=null},::use);return@Column }
                if(!caption && !canBrowse) {
                    Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(16.dp)) {
                        Empty(Icons.Rounded.Lock,"Khung dành cho Gold","Bạn vẫn có thể chụp ảnh đơn hoặc ghép 4 ảnh ngay trên máy.")
                        Primary("Trở về camera",click=close)
                        if(!booth && s.selectedFrame!=null) TextButton(onClick={select(null)}) { Text("Gỡ khung") }
                    }
                    return@Column
                }
                Field(query,{query=it.takeCodePoints(90)},if(caption) "Tìm caption, cảm xúc…" else "Tìm tên khung…",leading={Icon(Icons.Rounded.Search,null,tint=Muted)},trailing={
                    if(query.isNotBlank()) IconButton(onClick={ query="" }) {Icon(Icons.Rounded.Cancel,"Xóa từ khóa")}
                })
                if(!caption || groups.isNotEmpty()) {
                    val options=if(caption) listOf("Tất cả") else listOf("Tất cả",savedTitle)
                    val active=if(!caption && group==FAVORITES) savedTitle else group.ifEmpty {"Tất cả"}
                    LibraryChoices(options+groups,active) {
                        group=when {it=="Tất cả"->"";!caption && it==savedTitle->FAVORITES;else->it}
                        focus.clearFocus()
                    }
                }
                if(issue.isNotEmpty()) Row(verticalAlignment=Alignment.CenterVertically) {
                    Box(Modifier.weight(1f)) {Hint(issue,warning=true)};TextButton(onClick={retry++}) {Text("Thử lại")}
                }
                if(loading || busy.isNotEmpty()) LinearProgressIndicator(Modifier.fillMaxWidth())
                LazyColumn(Modifier.fillMaxWidth().weight(1f),state=state,contentPadding=PaddingValues(top=5.dp,bottom=24.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
                    if(!caption && s.demo) item {Hint(if(booth) "Khung mẫu · Chọn một khung rồi chụp từng ô. Đăng nhập Gold để mở kho PTB." else "Khung mẫu · Đăng nhập Gold để mở kho khung ảnh.")}
                    if(caption && s.preset!=null) item {TextButton(onClick={s.preset=null;close()}) {Text("Dùng chữ thường, giữ nội dung")}}
                    if(!caption && !booth && s.selectedFrame!=null) item {TextButton(onClick={select(null)}) {Text("Gỡ khung")}}
                    if(!loading && issue.isBlank() && visibleCaptions.isEmpty() && visibleFrames.isEmpty()) item {
                        Hint(if(!caption && group==FAVORITES && liked.isEmpty()) "Chạm vào tim trên khung để lưu vào mục Yêu thích." else "Không tìm thấy mẫu phù hợp.")
                    }
                    if(caption) items(visibleCaptions,key={it.id}) { item ->
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(ProfileSurface).clickable(role=Role.Button) {
                            focus.clearFocus()
                            item.compose("","",0,s.streak,s.partialStreak)?.takeUnless {item.tool=="zodiac"}?.let {use(item,it)} ?: run {edit=item}
                        }.padding(10.dp),horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically) {
                            Box(Modifier.weight(1f)) {CaptionChip(item,item.label)}
                            val picked=s.preset?.id==item.id
                            Icon(if(picked) Icons.Rounded.CheckCircle else if(item.tool.isNotEmpty()) Icons.Rounded.ChevronRight else Icons.Rounded.Add,null,tint=if(picked) Honey else Muted,modifier=Modifier.size(21.dp))
                        }
                    } else items(visibleFrames.chunked(2),key={it.first().key}) { row ->
                        Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                            row.forEach { frame ->
                                val picked=frame.key==(if(booth) s.boothFrame else s.selectedFrame)?.item?.key
                                val shape=RoundedCornerShape(18.dp)
                                Column(Modifier.weight(1f).clip(shape).background(ProfileControl).border(1.dp,if(picked) Honey else PageText.copy(.08f),shape).clickable(enabled=busy.isEmpty(),role=Role.Button) { pick(frame) }.padding(8.dp)) {
                                    val thumb by produceState<android.graphics.Bitmap?>(null,frame,retry) {
                                        value=null
                                        try { value=images.image(frame,true) } catch(c:CancellationException) { throw c } catch(_:Exception) { }
                                    }
                                    Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(12.dp)).background(if(booth) Color(0xff3c3a47) else Color(0xff898696)),contentAlignment=Alignment.Center) {
                                        thumb?.let {Image(it.asImageBitmap(),null,Modifier.fillMaxSize(),contentScale=ContentScale.Fit)} ?: Icon(Icons.Rounded.Photo,null,tint=Color.White)
                                        if(booth) Text(frame.slots.size.toString()+" ô",Modifier.align(Alignment.TopStart).padding(5.dp).background(Ink.copy(.78f),CircleShape).padding(horizontal=8.dp,vertical=3.dp),fontSize=12.sp,color=Color.White)
                                        val favorite=frame.id in favorites
                                        IconButton(onClick={toggleFavorite(frame)},enabled=busy.isEmpty(),modifier=Modifier.align(Alignment.TopEnd).size(48.dp).semantics { selected=favorite }) {
                                            Icon(if(favorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                                if(favorite) "Bỏ yêu thích ${frame.name}" else "Yêu thích ${frame.name}",
                                                Modifier.background(PageColor.copy(.94f),CircleShape).padding(7.dp).size(19.dp),tint=if(favorite) Pink else PageText)
                                        }
                                        if(busy==frame.key) Progress()
                                    }
                                    Text(frame.name,Modifier.padding(top=7.dp),fontSize=14.sp,lineHeight=18.sp,fontWeight=FontWeight.SemiBold,maxLines=2,overflow=TextOverflow.Ellipsis)
                                }
                            }
                            if(row.size==1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
        }
    }
}
