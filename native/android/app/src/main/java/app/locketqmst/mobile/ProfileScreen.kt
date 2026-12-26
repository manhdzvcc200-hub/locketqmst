package app.locketqmst.mobile

import android.content.Context
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter

internal val CompactProfile:Boolean @Composable get()=LocalConfiguration.current.screenHeightDp<818

@Composable internal fun Profile(s:MobileState) {
    val me=s.user ?: return
    val ctx=LocalContext.current as MainActivity
    var leave by remember { mutableStateOf(false) }
    var story by remember(s.session,me.id) { mutableStateOf(false) }
    var recapDemo by remember { mutableStateOf(false) }
    var filter by rememberSaveable { mutableStateOf(AlbumFilter.ALL) }
    var selectedDay by rememberSaveable { mutableStateOf<String?>(null) }
    val preferences=remember(ctx) { ctx.getSharedPreferences("profile_pins",Context.MODE_PRIVATE) }
    var saved by remember(s.session,me.id) { mutableStateOf(if(s.demo) emptyList() else readPins(preferences.getString(me.id,null))) }
    var enabled by remember(s.profileAccess,s.demo) { mutableStateOf(s.demo || s.profileAccess.valid()) }
    LaunchedEffect(s.profileAccess) {
        s.profileAccess.until?.let { deadline ->
            if(enabled && !s.demo) {
                delay(Duration.between(Instant.now(),deadline).toMillis().coerceAtLeast(0L))
                enabled=false
            }
        }
    }
    val pins=when { s.demo -> s.demoPins; enabled -> saved; else -> emptyList() }
    val album=remember(s.history.items,me.id,pins) { ProfileAlbum(s.history.items,me.id,pins) }
    val day=selectedDay?.takeIf { it in album.days } ?: album.days.firstOrNull()
    val photos=remember(album,filter,day) { album.visible(filter,day) }
    val count=if(s.history.loaded) s.history.items.size.toString()+(if(s.history.cursor!=null) "+" else "") else "—"
    fun save(ids:List<String>) {
        if(s.user?.id!=me.id || !enabled) return
        if(s.demo) s.demoPins=ids else if(s.profileAccess.valid()) {
            saved=ids
            preferences.edit().putString(me.id,JSONArray(ids).toString()).apply()
        }
    }
    if(story) StoryEditor(s) { story=false }
    if(recapDemo) Confirm("QMST Recap","Đăng nhập để ghép kỷ niệm thành video. Bạn cũng có thể tạo Story bằng ảnh mẫu ngay trên máy.","Tạo Story",{ recapDemo=false }) {
        recapDemo=false; story=true
    }
    Screen(s,Tab.PROFILE) {
        item("profile-heading") { ProfileHeader(s) }
        item("profile-card") {
            ProfileCard(s,me,count,s.demo || (enabled && s.showBadge)) {
                if(s.demo) recapDemo=true else ctx.studio("recap")
            }
        }
        item("album-controls") {
            AlbumControls(count,pins.size,filter,album.days,day,{filter=it},{selectedDay=it})
        }
        if(filter==AlbumFilter.PINNED) item("pins") {
            Column(verticalArrangement=Arrangement.spacedBy(6.dp)) {
                Hint(if(enabled) "Ghim tối đa 4 ảnh trên thiết bị này." else "Ghim ảnh dành cho thành viên Gold.")
                if(album.missing.isNotEmpty() && s.history.loaded) {
                    if(s.history.cursor!=null) Hint("Một số ảnh ghim ở trang sau. Chọn Xem thêm ảnh để tìm tiếp.")
                    else TextButton(onClick={save(pins-album.missing.toSet())}) { Text("Bỏ ghim ảnh không còn trong hồ sơ") }
                }
            }
        }
        items(photos.chunked(3),key={ "gallery-"+it.first().id }) { row ->
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(7.dp)) {
                for(m in row) key(m.id) {
                    Box(Modifier.weight(1f).aspectRatio(1f).clip(RoundedCornerShape(16.dp))) {
                        Photo(s,m,Modifier.fillMaxSize().clickable(role=Role.Button,onClickLabel="Xem ảnh") { s.push(Panel.ViewPhoto(m)) })
                        if(enabled) {
                            val pinned=m.id in pins
                            IconButton(onClick={
                                val next=togglePin(pins,me.id,m)
                                if(next==pins) s.notice="Bạn có thể ghim tối đa 4 ảnh. Hãy bỏ ghim một ảnh trước."
                                else save(next)
                            },modifier=Modifier.align(Alignment.TopStart).size(48.dp)) {
                                Box(Modifier.size(30.dp).background(if(pinned) Sun else Ink.copy(.68f),CircleShape),contentAlignment=Alignment.Center) {
                                    Icon(if(pinned) Icons.Rounded.PushPin else Icons.Outlined.PushPin,
                                        if(pinned) "Bỏ ghim ảnh" else "Ghim ảnh",Modifier.size(17.dp),tint=if(pinned) Ink else Color.White)
                                }
                            }
                        }
                    }
                }
                repeat(3-row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
        if(s.history.loaded && photos.isEmpty() && "history" !in s.loading && s.errors["history"]==null) item("empty") {
            when(filter) {
                AlbumFilter.PINNED -> if(enabled && pins.isEmpty()) Empty(Icons.Outlined.PushPin,"Chưa ghim ảnh","Chạm vào ghim ở góc ảnh trong mục Tất cả.")
                AlbumFilter.DATE -> Empty(Icons.Outlined.CalendarToday,"Chưa có ngày để chọn","Ảnh có ngày đăng sẽ xuất hiện ở đây.")
                AlbumFilter.ALL -> Empty(Icons.Outlined.Image,"Chưa có ảnh","Khoảnh khắc bạn đăng sẽ xuất hiện ở đây.")
            }
        }
        if(s.history.cursor!=null && "history" !in s.loading && (filter!=AlbumFilter.PINNED || album.missing.isNotEmpty())) item("more") {
            Primary("Xem thêm ảnh",primary=false) { s.refresh("history",true) }
        }
        item("profile-actions") {
            Loading(s,"history")
            Entry(Icons.Outlined.AutoAwesome,"Story QMST","Ghép tối đa 4 ảnh thành một story") { story=true }
            TextButton(onClick={leave=true},enabled=!s.writing && !s.authBusy,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)) {
                if(s.authBusy) Progress() else Text(if(s.demo) "Rời bản thử" else "Đăng xuất",color=Pink)
            }
        }
    }
    if(leave) Confirm(if(s.demo) "Rời bản thử?" else "Đăng xuất?",if(s.demo) "Ảnh và tin nhắn thử sẽ bị xóa khỏi bộ nhớ." else "Bạn sẽ cần đăng nhập lại trên máy này.",if(s.demo) "Rời bản thử" else "Đăng xuất",{leave=false}) {leave=false;s.signOut()}
}

@Composable private fun ProfileHeader(s:MobileState) {
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(7.dp)) {
            BoxWithConstraints(Modifier.weight(1f)) {
                if(maxWidth>=167.dp) Brand() else Text("QMST",fontWeight=FontWeight.Black,color=Honey,fontSize=18.sp)
            }
            Box {
                ProfileCircle(Icons.Outlined.ChatBubbleOutline,"Hộp thư",Muted) { s.switch(Tab.INBOX) }
                if(s.threads.any { it.unread>0 }) Box(Modifier.align(Alignment.TopEnd).padding(4.dp).size(10.dp).background(Honey,CircleShape))
            }
            ProfileCircle(Icons.Rounded.MoreHoriz,"Mở thêm công cụ",Muted) { s.push(Panel.Tools) }
        }
        HorizontalDivider(Modifier.padding(top=if(CompactProfile) 6.dp else 8.dp,bottom=if(CompactProfile) 8.dp else 12.dp),color=PageText.copy(.10f))
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)) {
                Text(if(s.demo) "TÀI KHOẢN LOCKET · BẢN THỬ" else "TÀI KHOẢN LOCKET",color=Honey,
                    fontSize=11.sp,lineHeight=15.sp,fontWeight=FontWeight.Bold,letterSpacing=1.35.sp)
                Text("Locket của bạn",Modifier.semantics { heading() },fontWeight=FontWeight.Bold,
                    fontSize=26.sp,lineHeight=31.sp,letterSpacing=(-.85).sp)
            }
            ProfileCircle(Icons.Outlined.Settings,"Cài đặt và giao diện",Honey) { s.push(Panel.Settings) }
        }
        Text("Hồ sơ, ảnh đại diện và hoạt động của bạn.",Modifier.padding(top=4.dp,bottom=if(CompactProfile) 0.dp else 3.dp),color=Muted,fontSize=14.sp,lineHeight=20.sp)
    }
}

@Composable private fun ProfileCircle(icon:ImageVector,label:String,tint:Color,click:()->Unit) {
    IconButton(onClick=click,modifier=Modifier.size(48.dp).background(ProfileSurface,CircleShape).border(1.dp,PageText.copy(.11f),CircleShape)) {
        Icon(icon,label,Modifier.size(22.dp),tint=tint)
    }
}

@Composable private fun GoldHeart(size:Dp) {
    Box(Modifier.size(size).background(Sun,CircleShape).border(if(size>24.dp) 3.dp else 1.5.dp,Ink,CircleShape),contentAlignment=Alignment.Center) {
        Icon(Icons.Rounded.Favorite,null,Modifier.size(size*.55f),tint=Ink)
    }
}

@Composable private fun ProfileCard(s:MobileState,me:Person,count:String,badge:Boolean,recap:()->Unit) {
    val shape=RoundedCornerShape(22.dp)
    val tight=CompactProfile
    val avatarSize=if(tight) 86.dp else 94.dp
    Column(Modifier.fillMaxWidth().background(ProfileSurface,shape).border(1.dp,PageText.copy(.115f),shape).padding(horizontal=15.dp,vertical=if(tight) 12.dp else 15.dp),
        horizontalAlignment=Alignment.CenterHorizontally) {
        Box(Modifier.size(avatarSize),contentAlignment=Alignment.Center) {
            Box(Modifier.fillMaxSize().clip(CircleShape).clickable(role=Role.Button,onClickLabel="Chỉnh sửa hồ sơ") {s.push(Panel.EditProfile)}
                .semantics { contentDescription="Ảnh đại diện" }.border(3.dp,Sun,CircleShape),contentAlignment=Alignment.Center) {
                Avatar(me,avatarSize-11.dp)
            }
            if(badge) Box(Modifier.align(Alignment.BottomEnd)) { GoldHeart(29.dp) }
        }
        Row(Modifier.padding(top=if(tight) 6.dp else 9.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(7.dp)) {
            Text(me.name,Modifier.weight(1f,fill=false),fontSize=22.sp,fontWeight=FontWeight.Bold,lineHeight=26.sp,letterSpacing=(-.5).sp,
                textAlign=TextAlign.Center,maxLines=3,overflow=TextOverflow.Ellipsis)
            if(badge) GoldHeart(22.dp)
        }
        if(me.username.isNotBlank()) Text("@"+me.username.trimStart('@'),Modifier.padding(top=2.dp),color=Muted,fontSize=14.sp,lineHeight=19.sp,
            textAlign=TextAlign.Center,maxLines=2,overflow=TextOverflow.Ellipsis)
        if(badge) Row(Modifier.padding(top=6.dp).border(1.dp,Honey.copy(.33f),CircleShape).padding(horizontal=10.dp,vertical=4.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)) {
            GoldHeart(18.dp)
            Text("Locket Gold Member",fontSize=12.sp,lineHeight=16.sp,color=Honey,fontWeight=FontWeight.Bold)
        }
        BoxWithConstraints(Modifier.fillMaxWidth().padding(vertical=if(tight) 8.dp else 12.dp)) {
            val compact=maxWidth.value/LocalDensity.current.fontScale < 288f
            val values=listOf(count, if("friends" in s.complete) s.friends.size.toString() else "—",
                if(s.demo || s.shields!=null || s.streak>0 || s.history.loaded) s.streak.toString()+(if(s.partialStreak) "+" else "")+" ngày" else "—",s.shields?.toString() ?: "—")
            val labels=listOf("Khoảnh khắc","Bạn bè","Chuỗi","Khiên")
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                (0..3).toList().chunked(if(compact) 2 else 4).forEach { row ->
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                        row.forEachIndexed { index,n ->
                            if(index>0) VerticalDivider(Modifier.height(42.dp),color=PageText.copy(.10f))
                            val area=Modifier.weight(if(n==0 && !compact) 1.28f else 1f).heightIn(min=46.dp)
                            val tap=when(n) {
                                1 -> Modifier.clickable(role=Role.Button) {s.switch(Tab.FRIENDS)}
                                2,3 -> Modifier.clickable(role=Role.Button) {s.push(Panel.Streak)}
                                else -> Modifier
                            }
                            Column(area.then(tap).semantics(mergeDescendants=true) { },horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center) {
                                Text(values[n],fontWeight=FontWeight.Bold,fontSize=16.sp,lineHeight=21.sp,textAlign=TextAlign.Center)
                                Text(labels[n],fontSize=12.sp,lineHeight=17.sp,color=Muted,textAlign=TextAlign.Center)
                            }
                        }
                    }
                }
            }
        }
        ProfileButton(Icons.Outlined.Visibility,"Ai đã xem hồ sơ"+(s.visits?.let { " ("+it.count+")" } ?: ""),accent=true) { s.push(Panel.Visits) }
        Spacer(Modifier.height(8.dp))
        ProfileButton(Icons.Outlined.Edit,"Chỉnh sửa hồ sơ") { s.push(Panel.EditProfile) }
        Spacer(Modifier.height(8.dp))
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val columns=if(maxWidth.value/LocalDensity.current.fontScale<284f) 2 else 4
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                (0..3).toList().chunked(columns).forEach { group ->
                    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                        for(n in group) {
                            val slot=Modifier.weight(1f).fillMaxHeight()
                            when(n) {
                                0 -> ProfileButton(Icons.Outlined.Videocam,"Recap",slot,true,true,recap)
                                1 -> ProfileButton(Icons.Outlined.LocalFireDepartment,"Chuỗi",slot,small=true) {s.push(Panel.Streak)}
                                2 -> ProfileButton(Icons.Outlined.Tune,"Cài đặt",slot,small=true) {s.push(Panel.Settings)}
                                else -> ProfileButton(Icons.Outlined.AutoAwesome,"Tiện ích",slot,small=true) {s.push(Panel.Tools)}
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable private fun ProfileButton(icon:ImageVector,label:String,modifier:Modifier=Modifier,accent:Boolean=false,small:Boolean=false,click:()->Unit) {
    val shape=RoundedCornerShape(14.dp)
    val bg=if(accent) MaterialTheme.colorScheme.primaryContainer else ProfileControl
    val edge=if(accent) Honey.copy(.33f) else PageText.copy(.095f)
    val button=modifier.fillMaxWidth().heightIn(min=if(small) 56.dp else 48.dp).clip(shape).background(bg).border(1.dp,edge,shape)
        .clickable(role=Role.Button,onClick=click).padding(horizontal=if(small) 2.dp else 12.dp,vertical=7.dp)
    val textColor=if(accent) Honey else PageText
    if(small) Column(button,horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(4.dp,Alignment.CenterVertically)) {
        Icon(icon,null,Modifier.size(18.dp),tint=Honey)
        Text(label,fontWeight=FontWeight.SemiBold,fontSize=13.sp,lineHeight=17.sp,textAlign=TextAlign.Center,color=textColor)
    } else Row(button,verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp,Alignment.CenterHorizontally)) {
        Icon(icon,null,Modifier.size(19.dp),tint=Honey)
        Text(label,fontWeight=FontWeight.SemiBold,fontSize=15.sp,lineHeight=21.sp,textAlign=TextAlign.Center,color=textColor)
    }
}

@Composable private fun AlbumControls(count:String,pinned:Int,filter:AlbumFilter,days:List<String>,day:String?,choose:(AlbumFilter)->Unit,select:(String)->Unit) {
    var expanded by remember { mutableStateOf(false) }
    val formatter=remember { DateTimeFormatter.ofPattern("dd/MM/yyyy") }
    val scroll=rememberScrollState()
    LaunchedEffect(filter,scroll.maxValue) {
        if(scroll.maxValue!=Int.MAX_VALUE && filter!=AlbumFilter.PINNED) scroll.animateScrollTo(if(filter==AlbumFilter.ALL) 0 else scroll.maxValue)
    }
    Column(Modifier.fillMaxWidth().padding(top=if(CompactProfile) 0.dp else 4.dp),verticalArrangement=Arrangement.spacedBy(7.dp)) {
        Row(Modifier.horizontalScroll(scroll),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            AlbumFilter.entries.forEach { item ->
                val chosen=filter==item
                val icon=when(item) {AlbumFilter.ALL->Icons.Outlined.GridView; AlbumFilter.PINNED->Icons.Outlined.PushPin; AlbumFilter.DATE->Icons.Outlined.CalendarToday}
                val title=when(item) {AlbumFilter.ALL->"Tất cả ($count)"; AlbumFilter.PINNED->"Được ghim ($pinned)"; AlbumFilter.DATE->"Theo ngày"}
                val color=if(chosen) Honey else PageText
                Row(Modifier.heightIn(min=48.dp).clip(CircleShape).background(if(chosen) MaterialTheme.colorScheme.primaryContainer else ProfileSurface)
                    .border(1.dp,if(chosen) Honey.copy(.35f) else PageText.copy(.11f),CircleShape)
                    .selectable(chosen,role=Role.Tab,onClick={choose(item)}).padding(horizontal=13.dp,vertical=6.dp),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                    Icon(icon,null,Modifier.size(17.dp),tint=Honey)
                    Text(title,color=color,fontSize=14.sp,fontWeight=FontWeight.SemiBold)
                }
            }
        }
        if(filter==AlbumFilter.DATE && day!=null) Box {
            TextButton(onClick={expanded=true}) {
                Text(LocalDate.parse(day).format(formatter));Icon(Icons.Rounded.ExpandMore,"Chọn ngày đăng")
            }
            DropdownMenu(expanded=expanded,onDismissRequest={expanded=false},modifier=Modifier.heightIn(max=330.dp),containerColor=ProfileSurface) {
                days.forEach { date -> DropdownMenuItem(text={Text(LocalDate.parse(date).format(formatter))},
                    trailingIcon={ if(date==day) Icon(Icons.Rounded.Check,null,tint=Honey) },onClick={select(date);expanded=false}) }
            }
        }
    }
}

@Composable internal fun ProfileVisitors(s:MobileState) {
    val scope=rememberCoroutineScope()
    val busy="profile-views" in s.loading
    val issue=s.errors["profile-views"]
    LaunchedEffect(Unit) { s.loadVisits() }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Ai đã xem hồ sơ") {
            if(s.demo) Spacer(Modifier.size(48.dp)) else Action(Icons.Rounded.Refresh,"Tải lại lượt xem",enabled=!busy) {scope.launch { s.loadVisits(true) }}
        }
        LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(18.dp),verticalArrangement=Arrangement.spacedBy(14.dp)) {
            if(busy) item {Progress()}
            if(issue!=null) item {Hint(issue,warning=true)}
            if(s.demo) item { Hint("Bản thử trên máy · Dữ liệu mẫu") }
            s.visits?.let { visits ->
                item { Head(visits.count.toString()+" bạn trong 24 giờ qua") }
                if(!s.demo) item {Hint("Lượt xem trên LocketQMST được lưu tạm thời và có thể chưa đầy đủ.")}
                if(s.demo || s.profileAccess.valid()) {
                    items(visits.people,key={it.id}) { visit ->
                        val person=s.person(visit.id)
                        PersonRow(person,Modifier.fillMaxWidth().clickable(role=Role.Button) { s.push(Panel.History(person)) },relative(visit.date))
                    }
                } else item {Hint("Danh sách người xem dành cho thành viên Gold.")}
            }
        }
    }
}
