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
import android.graphics.Bitmap
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.ImeAction
import org.json.JSONObject
import java.time.*
import java.time.temporal.WeekFields
import java.time.format.DateTimeFormatter
import java.util.UUID

@Composable internal fun Profile(s:MobileState) {
    val me=s.user ?:return
    val ctx=LocalContext.current as MainActivity
    var leave by remember {mutableStateOf(false)}
    var story by remember(s.session, me.id) { mutableStateOf(false) }
    if(story) StoryEditor(s) { story=false }
    Screen(s,Tab.PROFILE) {
        item { Row(verticalAlignment=Alignment.CenterVertically) {Title("Cá nhân",Modifier.weight(1f));Action(Icons.Rounded.Settings,"Cài đặt và công cụ") {s.push(Panel.Settings)} } }
        item {
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(16.dp),verticalAlignment=Alignment.CenterVertically) {
                Avatar(me,78.dp)
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)) {
                    Text(me.name,fontWeight=FontWeight.Bold,fontSize=22.sp,maxLines=2,overflow=TextOverflow.Ellipsis)
                    if(me.username.isNotEmpty()) Hint("@"+me.username)
                    if(s.gold) Text("★  Gold",color=Honey,fontWeight=FontWeight.Bold,fontSize=14.sp)
                }
                Action(Icons.Rounded.Edit,"Chỉnh sửa hồ sơ") {s.push(Panel.EditProfile)}
            }
        }
        item { Entry(Icons.Rounded.LocalFireDepartment,"Chuỗi "+s.streak+" ngày",if(s.streak>0) "Giữ nhịp nhé!" else "Bắt đầu hôm nay") {s.push(Panel.Streak)} }
        item { Entry(Icons.Rounded.AutoAwesome,"Story QMST","Ghép tối đa 4 ảnh thành một story") { story=true } }
        if(!s.demo) item { Entry(Icons.Rounded.Movie,"QMST Recap","Kỷ niệm của bạn") {ctx.studio("recap")} }
        item { Head("Khoảnh khắc của bạn") }
        grid(s,s.history.items)
        if(s.history.loaded && s.history.items.isEmpty()) item { Empty(Icons.Rounded.Image,"Chưa có ảnh","Khoảnh khắc bạn đăng sẽ xuất hiện ở đây.") }
        if(s.history.cursor!=null && "history" !in s.loading) item { Primary("Xem thêm ảnh",primary=false) {s.refresh("history",true)} }
        item {
            Loading(s,"history")
            TextButton(onClick={leave=true},enabled=!s.writing && !s.authBusy,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)) {
                if(s.authBusy) Progress() else Text(if(s.demo) "Rời bản thử" else "Đăng xuất",color=Pink)
            }
        }
    }
    if(leave) Confirm(if(s.demo) "Rời bản thử?" else "Đăng xuất?",if(s.demo) "Ảnh và tin nhắn thử sẽ bị xóa khỏi bộ nhớ." else "Bạn sẽ cần đăng nhập lại trên máy này.",if(s.demo) "Rời bản thử" else "Đăng xuất",{leave=false}) {leave=false;s.signOut()}
}
@Composable internal fun Entry(icon:ImageVector,title:String,detail:String="",click:()->Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(SurfaceShade).clickable(role=Role.Button,onClick=click).padding(16.dp),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
        Icon(icon,null,tint=Honey);Column(Modifier.weight(1f)) {Text(title,fontWeight=FontWeight.Bold);Hint(detail)};Icon(Icons.Rounded.ChevronRight,null,tint=Muted)
    }
}
@Composable internal fun Tools(s:MobileState) {
    val ctx=LocalContext.current as MainActivity
    val settings=s.panels.lastOrNull()==Panel.Settings
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,if(settings) "Cài đặt" else "Công cụ")
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(18.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            Entry(Icons.Rounded.Person,"Chỉnh sửa hồ sơ") { s.push(Panel.EditProfile) }
            Entry(Icons.Rounded.LocalFireDepartment,"Chuỗi và thành tích") { s.push(Panel.Streak) }
            Entry(Icons.Rounded.DateRange,"Rollcall","Album theo tuần") { s.push(Panel.Rollcall) }
            Entry(Icons.Rounded.NotificationsNone,"Thông báo") { s.push(Panel.Activity) }
            if(s.demo) Hint("Bản thử chỉ dùng dữ liệu trên máy. Đăng nhập để đồng bộ với bạn bè và sử dụng thêm công cụ.")
            else {
                if(s.gold) Entry(Icons.Rounded.EventAvailable,"Lịch đăng ảnh") { s.push(Panel.Schedule) }
                Head("Studio mở rộng")
                Hint("Các công cụ sau mở trang LocketQMST trong ứng dụng và cần kết nối mạng.")
                Entry(Icons.Rounded.Movie,"QMST Recap") {ctx.studio("recap")}
                Entry(Icons.Rounded.VideoCameraBack,"Video và Photobooth Live") {ctx.studio("camera")}
                Entry(Icons.Rounded.Collections,"Kỷ niệm và album") {ctx.studio("profile")}
                Entry(Icons.Rounded.Settings,"Cài đặt tài khoản") {ctx.studio("settings")}
            }
            Text("LocketQMST · "+BuildConfig.VERSION_NAME,Modifier.fillMaxWidth().padding(vertical=16.dp),color=Muted,textAlign=TextAlign.Center,fontSize=13.sp)
        }
    }
}
@Composable internal fun EditProfile(s:MobileState) {
    val me=s.user ?: return
    val ctx=LocalContext.current;val scope=rememberCoroutineScope()
    var original by remember {mutableStateOf<JSONObject?>(null)}
    var first by remember {mutableStateOf("")};var last by remember {mutableStateOf("")};var birth by remember {mutableStateOf("")}
    var avatar by remember {mutableStateOf<Bitmap?>(null)};var issue by remember {mutableStateOf("")};var token by remember {mutableIntStateOf(0)}
    var importing by remember {mutableStateOf(false)}
    val picker=rememberLauncherForActivityResult(PickVisualMedia()) {uri->if(uri!=null) scope.launch {
        importing=true
        try {avatar=withContext(Dispatchers.IO) {square(libraryPhoto(ctx,uri),512)}}
        catch(e:Exception) {if(e !is CancellationException) issue="Không đọc được ảnh này."} finally {importing=false}
    } }
    LaunchedEffect(token) {
        issue=""
        try {
            val profile=if(s.demo) json("id" to me.id,"firstName" to me.name) else s.request("profile").obj("user")
            if(profile.str("id")!=me.id) throw AppError("Chưa đọc được hồ sơ.")
            first=profile.str("firstName");last=profile.str("lastName");birth=profile.str("birthdate");original=profile
        } catch(e:Exception) { if((e as? AppError)?.expired==true) s.handle(e) else issue="Không tải được hồ sơ." }
    }
    fun update() {
        val raw=original ?: return
        val changes=JSONObject()
        mapOf("firstName" to first.trim(),"lastName" to last.trim(),"birthdate" to birth.trim()).forEach { (k,v) -> if(v!=raw.str(k)) changes.put(k,v) }
        if(changes.has("firstName") && first.isBlank()) {issue="Tên không được bỏ trống.";return}
        if(changes.has("birthdate") && runCatching {LocalDate.parse(birth.trim())<=LocalDate.now()}.getOrDefault(false).not()) {issue="Ngày sinh cần có dạng năm-tháng-ngày và không ở tương lai.";return}
        if(changes.length()==0) {s.pop();return}
        s.write(onError={issue=it}) {
            if(s.demo) s.updatedProfile(me.copy(name=(first.trim()+" "+last.trim()).trim()))
            else {
                val result=s.request("profile",changes);val user=Person(result.obj("user"))
                if(!result.optBoolean("updated") || user.id!=me.id) throw AppError("Chưa xác nhận được hồ sơ. Hãy kiểm tra trước khi lưu lại.")
                s.updatedProfile(user)
            }
            s.finishPanel();s.notice="Đã lưu hồ sơ."
        }
    }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Chỉnh sửa hồ sơ")
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(18.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(14.dp)) {
            if(original==null && issue.isEmpty()) Progress()
            Hint(issue,warning=true)
            if(original==null && issue.isNotEmpty()) TextButton(onClick={token++}) {Text("Thử lại")}
            if(original!=null) {
                val face=avatar
                if(face!=null) Image(face.asImageBitmap(),"Ảnh đại diện mới",Modifier.size(102.dp).clip(CircleShape)) else Avatar(me,102.dp)
                if(!s.demo) {
                    if(face==null) TextButton(onClick={picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))},enabled=!s.writing && !importing) { Text(if(importing) "Đang mở ảnh…" else "Chọn ảnh đại diện") }
                    else Row {
                        TextButton(onClick={avatar=null},enabled=!s.writing) {Text("Bỏ chọn")}
                        TextButton(onClick={ s.write(onError={issue=it}) {
                            val data=withContext(Dispatchers.Default) {jpeg(face,avatar=true)}
                            val result=s.request("locket/update-avatar",json("image" to data));val user=Person(result.obj("user"))
                            if(!result.optBoolean("updated") || user.id!=me.id || user.avatar.isEmpty()) throw AppError("Chưa xác nhận được ảnh đại diện. Kiểm tra trước khi thử lại.")
                            s.updatedProfile(user);avatar=null;issue="";s.notice=result.str("warning").ifEmpty {result.str("sessionWarning")}.ifEmpty {"Đã đổi ảnh đại diện."}
                        } },enabled=!s.writing) {Text("Lưu ảnh đại diện")}
                    }
                }
                Field(first,{first=it.takeCodePoints(100)},"Tên",enabled=!s.writing)
                Field(last,{last=it.takeCodePoints(100)},"Họ",enabled=!s.writing)
                if(!s.demo) Field(birth,{birth=it.take(10)},"Ngày sinh (YYYY-MM-DD)",enabled=!s.writing,keyboard=KeyboardOptions(imeAction=ImeAction.Done))
                Primary(if(s.demo) "Lưu trong bản thử" else "Lưu hồ sơ",enabled=!importing && avatar==null,busy=s.writing) { update() }
            }
        }
    }
}
@Composable internal fun Streak(s:MobileState) {
    val ctx=LocalContext.current as MainActivity
    val count=s.streak;val next=listOf(3,7,14,30,100,365).firstOrNull {it>count} ?: ((count/365)+1)*365
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Chuỗi ngày đăng")
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(16.dp)) {
            Icon(Icons.Rounded.LocalFireDepartment,null,tint=Honey,modifier=Modifier.size(90.dp))
            Title(""+count+" ngày")
            Hint(if(s.partialStreak) "Chuỗi tạm tính từ phần lịch sử đã tải." else "Đăng mỗi ngày để giữ chuỗi của bạn.",center=true)
            LinearProgressIndicator(progress={count.toFloat()/next},modifier=Modifier.fillMaxWidth().height(10.dp).clip(CircleShape),color=Honey,trackColor=SurfaceShade)
            Head("Còn "+(next-count)+" ngày đến mốc "+next)
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceEvenly) {
                listOf(3,7,14,30,100,365).forEach { n -> Column(horizontalAlignment=Alignment.CenterHorizontally) {
                    Icon(if(n<=count) Icons.Rounded.Stars else Icons.Rounded.Lock,null,tint=if(n<=count) Honey else Muted)
                    Text(n.toString(),fontSize=13.sp,color=if(n<=count) Honey else Muted)
                } }
            }
            Primary("Chụp khoảnh khắc",icon=Icons.Rounded.PhotoCamera) {s.panels.clear();s.switch(Tab.CAMERA)}
            if(!s.demo) Entry(Icons.Rounded.PeopleAlt,"Chuỗi đôi và khiên bảo vệ","Mở trong Studio") {ctx.studio("streak")}
        }
    }
}
@Composable internal fun Rollcall(s:MobileState) {
    var offset by rememberSaveable {mutableIntStateOf(0)}
    val monday=LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).with(DayOfWeek.MONDAY).minusWeeks(offset.toLong())
    val fmt=DateTimeFormatter.ofPattern("dd/MM")
    val year=monday.get(WeekFields.ISO.weekBasedYear());val week=monday.get(WeekFields.ISO.weekOfWeekBasedYear())
    var page by remember {mutableStateOf(listOf<Moment>())};var loading by remember {mutableStateOf(true)};var issue by remember {mutableStateOf("")};var retry by remember {mutableIntStateOf(0)}
    LaunchedEffect(offset,retry) {
        page=emptyList();loading=true;issue=""
        try {
            page=if(s.demo) {if(offset==0) s.feed.items else emptyList()} else s.request("rollcall?year="+year+"&week="+week).rows("posts").map(::Moment).filter {it.id.isNotBlank()}.distinctBy {it.id}
        } catch(e:Exception) { if(e !is CancellationException) { if((e as? AppError)?.expired==true) s.handle(e) else issue=(e as? AppError)?.message ?: "Chưa tải được Rollcall." } }
        finally {loading=false}
    }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Rollcall")
        Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=6.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.SpaceBetween) {
            Action(Icons.Rounded.ChevronLeft,"Tuần trước",enabled=year>2020 || week>1) {offset++}
            Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally) {Head("Tuần "+week+" · "+year);Hint(monday.format(fmt)+" – "+monday.plusDays(6).format(fmt))}
            Action(Icons.Rounded.ChevronRight,"Tuần sau",enabled=offset>0) {offset--}
        }
        key(offset) {LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(18.dp),verticalArrangement=Arrangement.spacedBy(16.dp),horizontalAlignment=Alignment.CenterHorizontally) {
            if(loading) item {Progress()} else if(issue.isNotBlank()) item {Hint(issue,warning=true);TextButton(onClick={retry++}) {Text("Thử lại")}}
            else if(page.isEmpty()) item {Empty(Icons.Rounded.DateRange,"Chưa có ảnh","Tuần này chưa có ảnh trong Rollcall.")}
            items(page,key={it.id}) {MomentRow(s,it)}
        } }
    }
}
@Composable internal fun Schedule(s:MobileState) {
    var jobs by remember {mutableStateOf(emptyList<JSONObject>())};var pending by remember {mutableStateOf<String?>(null)}
    var loading by remember {mutableStateOf(true)};var reload by remember {mutableIntStateOf(0)};var message by remember {mutableStateOf("")}
    LaunchedEffect(reload) {
        message="";loading=true
        try {val raw=s.request("scheduled-posts");jobs=raw.rows("jobs");if(!raw.optBoolean("available")) message="Máy chủ chưa bật hẹn giờ đăng."}
        catch(e:Exception) {s.handle(e);message="Chưa tải được lịch đăng."} finally {loading=false}
    }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Lịch đăng ảnh") {Action(Icons.Rounded.Refresh,"Làm mới",enabled=!loading && !s.writing) {reload++}}
        LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(18.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            if(loading) item {Progress()} else if(message.isNotEmpty()) item {Hint(message,warning=true)}
            else if(jobs.isEmpty()) item {Empty(Icons.Rounded.Schedule,"Chưa hẹn giờ","Bạn có thể chọn thời gian ở màn hình người nhận.")}
            items(jobs) {job ->
                val status=job.str("status")
                Row(Modifier.fillMaxWidth().background(SurfaceShade,RoundedCornerShape(18.dp)).padding(14.dp),verticalAlignment=Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(runCatching { localDate(Instant.parse(job.str("scheduledAt"))) }.getOrDefault("Lịch đăng"),fontWeight=FontWeight.Bold)
                        Hint(when(status) {"pending"->"Đang chờ";"publishing"->"Đang đăng";"published"->"Đã đăng";"cancelled"->"Đã hủy";"failed"->"Không thành công";else->"Chưa xác nhận, hãy kiểm tra trước khi đăng lại."})
                        Hint(job.str("error"),warning=true)
                    }
                    if(status=="pending") TextButton(enabled=!s.writing,onClick={pending=job.str("id")}) {Text("Hủy lịch",color=Pink)}
                }
            }
        }
    }
    pending?.let {id-> Confirm("Hủy lịch này?","Ảnh đang chờ sẽ không được đăng.","Hủy lịch",{pending=null}) {
        pending=null;s.write {
            val uuid=UUID.fromString(id).toString()
            val result=s.request("scheduled-posts/"+uuid+"/cancel",JSONObject())
            if(!result.optBoolean("cancelled")) throw AppError("Chưa xác nhận hủy lịch.")
            s.notice="Đã hủy lịch đăng.";reload++
        }
    } }
}

@Composable internal fun ActivityList(s:MobileState) {
    var current by remember {mutableStateOf<Moment?>(null)}
    var report by remember {mutableStateOf<JSONObject?>(null)}
    var busy by remember {mutableStateOf(false)};var retry by remember {mutableIntStateOf(0)}
    var issue by remember {mutableStateOf("")}
    LaunchedEffect(Unit) {
        s.load("history"); s.load("friend-requests",force=true); s.load("conversations",force=true); s.load("friends")
    }
    LaunchedEffect(Unit) { s.refreshBanner() }
    LaunchedEffect(current,retry) {
        val m=current ?:return@LaunchedEffect
        report=null;busy=true;issue=""
        try {
            if(!s.demo) {
                val data=s.request("moment-activity?momentId="+encode(m.id))
                if(data.str("momentId")!=m.id) throw AppError("Không xác nhận được khoảnh khắc.")
                report=data
            }
        } catch(e:Exception) {if(e !is CancellationException) { if((e as? AppError)?.expired==true) s.handle(e) else issue=(e as? AppError)?.message ?: "Chưa xem được lượt tương tác." } }
        finally {busy=false}
    }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,"Thông báo")
        LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(18.dp),verticalArrangement=Arrangement.spacedBy(14.dp)) {
            if(s.banner.isNotBlank() || s.demo) item("announcement") {
                NoticeCard(if (s.demo) "Thông báo mẫu · Mở Cá nhân → Story QMST để ghép và chia sẻ tối đa 4 ảnh." else s.banner)
            }
            invitations(s)
            item {
                val count=s.threads.sumOf { it.unread }
                Entry(Icons.AutoMirrored.Rounded.Chat,"Hộp thư",if(count>0) "$count tin nhắn chưa đọc" else "Xem tin nhắn") {
                    if(!s.writing) { s.panels.clear(); s.switch(Tab.INBOX) }
                }
                Loading(s,"conversations")
            }
            item {Head("Lượt xem và cảm xúc"); Hint("Chọn một ảnh của bạn để xem chi tiết.");Loading(s,"history")}
            if(s.history.loaded && s.history.items.isEmpty()) item { Empty(Icons.Rounded.Photo,"Chưa có ảnh","Hãy chia sẻ khoảnh khắc đầu tiên.") }
            item { LazyRow(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                items(s.history.items,key={it.id}) {m->Photo(s,m,Modifier.size(96.dp).clip(RoundedCornerShape(18.dp)).then(if(m==current) Modifier.border(3.dp,Honey,RoundedCornerShape(18.dp)) else Modifier).clickable {current=m})}
                if(s.history.cursor!=null) item {Action(Icons.Rounded.Add,"Tải ảnh cũ") {s.refresh("history",true)}}
            } }
            if(busy) item {Progress()} else if(issue.isNotBlank()) item { Hint(issue,warning=true);TextButton(onClick={retry++}) {Text("Thử lại")} }
            else if(s.demo) item {Hint("Ảnh thử không có lượt xem thật.")}
            else report?.let {raw->
                item {Head("Lượt xem · "+raw.optInt("viewCount"));if(raw.optBoolean("viewersLocked")) Hint("Danh sách người xem dành cho Gold.")}
                if(!raw.optBoolean("viewersLocked")) items(raw.rows("viewers")) {v -> PersonRow(s.person(v.str("uid"),Person(v)),detail=relative(v.str("viewedAt"))) }
                val reactions=raw.rows("reactions")
                item {Head("Cảm xúc · "+reactions.size); raw.rows("warnings").forEach {Hint(it.str("message"),warning=true)} }
                items(reactions) {r ->Row(verticalAlignment=Alignment.CenterVertically) {PersonRow(s.person(r.str("userId")),Modifier.weight(1f),relative(r.str("createdAt")));Text(r.str("reaction"),fontSize=26.sp)} }
            }
        }
    }
}
