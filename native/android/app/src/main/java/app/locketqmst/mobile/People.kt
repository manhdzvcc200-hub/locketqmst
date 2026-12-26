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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.ui.text.input.ImeAction
import java.util.UUID

@Composable internal fun PersonRow(person:Person,modifier:Modifier=Modifier,detail:String="") {
    Row(modifier.heightIn(min=52.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
        Avatar(person)
        Column(Modifier.weight(1f)) {
            Text(person.name,fontWeight=FontWeight.Bold,maxLines=2,overflow=TextOverflow.Ellipsis)
            val subtitle=detail.ifBlank { if(person.username.isBlank()) "" else "@"+person.username }
            if(subtitle.isNotBlank()) Text(subtitle,fontSize=14.sp,color=Muted,overflow=TextOverflow.Ellipsis,maxLines=2)
        }
    }
}
@Composable internal fun Search(term:String,onChange:(String)->Unit,onSearch:()->Unit={}) {
    val focus=LocalFocusManager.current
    Field(term,onChange,"Tên hoặc @username",keyboard=KeyboardOptions(imeAction=ImeAction.Search,autoCorrectEnabled=false),
        actions=KeyboardActions(onSearch={focus.clearFocus();onSearch()}),leading={ Icon(Icons.Rounded.Search,null,tint=Muted) },trailing={
            if(term.isNotEmpty()) IconButton(onClick={onChange("")}) { Icon(Icons.Rounded.Cancel,"Xóa từ khóa",tint=Muted) }
        })
}
internal fun Person.matches(search:String):Boolean {
    val term=search.trim().trimStart('@');return term.isEmpty() || name.contains(term,true) || username.contains(term,true)
}
internal fun LazyListScope.invitations(s:MobileState) {
    if(s.invites.isNotEmpty()) {
        item { Head("Lời mời · "+s.invites.size) }
        items(s.invites,key={"invite-"+it.id}) { p ->
            Row(verticalAlignment=Alignment.CenterVertically) {PersonRow(p,Modifier.weight(1f));TextButton(onClick={s.friendship(p,"accept")},enabled=!s.writing) { Text("Đồng ý") } }
        }
    }
    if("friend-requests" in s.loading || s.errors["friend-requests"]!=null) item { Loading(s,"friend-requests") }
}
@Composable internal fun Contacts(s:MobileState) {
    var query by rememberSaveable { mutableStateOf("") }
    var result by remember {mutableStateOf<Person?>(null)}
    var busy by remember {mutableStateOf(false)};var invited by remember {mutableStateOf(false)}
    var issue by remember {mutableStateOf("")};val scope=rememberCoroutineScope()
    val matches=s.friends.filter {it.matches(query)}
    fun lookup() {
        if(s.demo || busy || query.trim().trimStart('@').isBlank()) return
        busy=true;issue="";result=null;invited=false
        val input=query
        scope.launch {
            try {
                val person=Person(s.request("friend-search?username="+encode(input.trim().trimStart('@'))).obj("user"))
                if(input!=query) return@launch
                when {
                    person.id.isBlank() -> issue="Chưa tìm thấy người này."
                    person.id==s.user?.id -> issue="Đây là tài khoản của bạn."
                    s.friends.any {it.id==person.id} -> issue="Hai bạn đã kết bạn."
                    else -> result=person
                }
            } catch(e:Exception) { if(input==query) s.handle(e) } finally { busy=false }
        }
    }
    Screen(s,Tab.FRIENDS) {
        item {Title("Bạn bè")}
        item { Search(query,{query=it;issue="";result=null;invited=false},::lookup) }
        if(query.isNotBlank() && !s.demo) item {
            TextButton(onClick=::lookup,enabled=!busy) {Icon(Icons.Rounded.PersonAdd,null);Text(if(busy) "  Đang tìm…" else "  Tìm trên Locket")}
            Hint(issue)
        }
        result?.let { person -> item {
            Row(verticalAlignment=Alignment.CenterVertically) {
                PersonRow(person,Modifier.weight(1f))
                TextButton(enabled=!s.writing && !invited,onClick={ s.friendship(person,"request") { if(result==person) invited=true } }) {Text(if(invited) "Đã mời" else "Kết bạn")}
            }
        } }
        if(query.isEmpty()) invitations(s)
        item { Head("Bạn của bạn · "+matches.size);Loading(s,"friends") }
        if(matches.isEmpty() && "friends" in s.complete) item {
            Empty(Icons.Rounded.PeopleAlt,if(query.isEmpty()) "Chưa có bạn bè" else "Không có kết quả","Tìm một người bạn bằng tên hoặc tên đăng nhập.")
        }
        items(matches,key={"person-"+it.id}) { p ->
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                PersonRow(p,Modifier.weight(1f).clip(RoundedCornerShape(20.dp)).clickable {s.push(Panel.History(p))})
                Action(Icons.Rounded.ChatBubbleOutline,"Nhắn tin với "+p.name) {s.openChat(p)}
            }
        }
    }
}
@Composable internal fun FriendHistory(s:MobileState,p:Person) {
    var page by remember {mutableStateOf(PhotoPage())};var problem by remember {mutableStateOf("")}
    var busy by remember {mutableStateOf(false)};val scope=rememberCoroutineScope()
    suspend fun load() {
        if(busy) return
        busy=true;problem=""
        try {
            if(s.demo) page=PhotoPage(s.feed.items.filter {it.author.id==p.id},loaded=true)
            else {
                val raw=s.request("history?limit=18&userId="+encode(p.id)+(page.cursor?.let {"&cursor="+encode(it)} ?: ""))
                page=page.applyResponse(raw,page.cursor!=null,authorID=p.id)
            }
        } catch(e:Exception) { if((e as? AppError)?.expired==true) s.handle(e) else problem="Chưa tải được ảnh." }
        finally {busy=false}
    }
    LaunchedEffect(p.id) { load() }
    Column {
        Toolbar(s,"Khoảnh khắc") {Action(Icons.Rounded.ChatBubbleOutline,"Nhắn tin với "+p.name) {s.openChat(p)}}
        LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(18.dp),verticalArrangement=Arrangement.spacedBy(9.dp),horizontalAlignment=Alignment.CenterHorizontally) {
            item {Avatar(p,80.dp);Spacer(Modifier.height(10.dp));Head(p.name); if(p.username.isNotEmpty()) Hint("@"+p.username);Spacer(Modifier.height(16.dp))}
            grid(s,page.items)
            if(page.loaded && page.items.isEmpty()) item { Hint("Chưa có ảnh được chia sẻ.") }
            if(busy) item {Progress()} else if(problem.isNotBlank() || page.cursor!=null) item {
                Hint(problem,warning=true);Primary(if(problem.isBlank()) "Xem thêm" else "Thử lại",primary=false) { scope.launch {load()} }
            }
        }
    }
}
@Composable internal fun Inbox(s:MobileState) {
    Screen(s,Tab.INBOX) {
        item { Row(verticalAlignment=Alignment.CenterVertically) {Title("Hộp thư",Modifier.weight(1f));Action(Icons.Rounded.Edit,"Tin nhắn mới") { s.switch(Tab.FRIENDS) } } }
        invitations(s)
        item {Head("Tin nhắn");Loading(s,"conversations")}
        if(s.threads.isEmpty() && "conversations" in s.complete) item {Empty(Icons.AutoMirrored.Rounded.Chat,"Chưa có tin nhắn","Mở Bạn bè để bắt đầu trò chuyện.")}
        items(s.threads,key={"thread-"+it.id}) { thread ->
            val peer=if(thread.group || thread.peer.isBlank()) Person("","Nhóm trò chuyện") else s.person(thread.peer)
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).clickable { s.openChat(peer,id=thread.id) }.padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically) {
                PersonRow(peer,Modifier.weight(1f),thread.last.ifBlank {"Khoảnh khắc"})
                Column(horizontalAlignment=Alignment.End) {
                    Text(relative(thread.date),fontSize=12.sp,color=Muted)
                    if(thread.unread>0) Text(thread.unread.toString(),Modifier.background(Honey,CircleShape).padding(horizontal=8.dp,vertical=3.dp),color=Ink,fontWeight=FontWeight.Bold,fontSize=12.sp)
                }
            }
        }
        if(!s.demo) item {TextButton(onClick={s.push(Panel.Activity)}) {Icon(Icons.Rounded.NotificationsNone,null);Text("  Tất cả hoạt động")}}
    }
}
@Composable internal fun Chat(s:MobileState,route:ChatRoute) {
    val p=route.person
    val group=p.id.isBlank()
    var id by remember {mutableStateOf(route.id)};var reply by remember {mutableStateOf(route.reply)}
    var messages by remember { mutableStateOf(s.demoChat[p.id].orEmpty()) }
    var cursor by remember {mutableStateOf<String?>(null)};var text by remember {mutableStateOf("")}
    var issue by remember {mutableStateOf("")};var busy by remember {mutableStateOf(false)}
    val scope=rememberCoroutineScope();val list=rememberLazyListState()
    suspend fun load(more:Boolean=false) {
        if(s.demo || busy || s.writing) return
        busy=true;issue=""
        try {
            if(id==null) {
                s.load("conversations")
                s.errors["conversations"]?.let {issue=it;return}
                id=s.threads.firstOrNull { it.peer==p.id }?.id
            }
            val thread=id ?: return
            val raw=s.request("messages?conversationId="+encode(thread)+(if(more) "&cursor="+encode(cursor.orEmpty()) else ""))
            if(raw.str("conversationId")!=thread || !raw.has("messages")) throw AppError("Chưa đọc được hội thoại.")
            val page=raw.rows("messages").map { ChatLine(it) }
            messages=(if(more) page+messages else page).distinctBy {it.id}
            cursor=raw.str("cursor").takeIf { raw.optBoolean("hasMore") && it.isNotBlank() && (!more || it!=cursor) }
            if(!more) list.scrollToItem(0)
        } catch(e:Exception) { if((e as? AppError)?.expired==true) s.handle(e) else issue=(e as? AppError)?.message ?: "Chưa đọc được tin nhắn." }
        finally {busy=false}
    }
    LaunchedEffect(route) {load()}
    fun send() {
        val body=text.trim()
        if(group || body.isBlank() || busy || s.writing) return
        if(body.codePointCount(0,body.length)>4000) {issue="Tin nhắn tối đa 4.000 ký tự.";return}
        issue=""
        s.write(onError={issue=it}) {
            if(s.demo) {
                if(id==null) id="demo-"+p.id
                messages=messages+ChatLine(UUID.randomUUID().toString(),body,true);s.demoChat[p.id]=messages
            } else {
                val raw=s.request("message",json("receiverId" to p.id,"text" to body,"momentId" to reply?.id))
                if(!raw.optBoolean("sent") || raw.str("conversationId").isBlank()) throw AppError("Chưa xác nhận gửi tin nhắn. Kiểm tra trước khi gửi lại.")
                id=raw.str("conversationId");messages=(messages+ChatLine(raw.obj("message"),true)).distinctBy { it.id }
            }
            s.sentChat(p,id!!,body);text="";reply=null
            scope.launch {list.animateScrollToItem(0)}
        }
    }
    Column(Modifier.fillMaxSize()) {
        Toolbar(s,p.name) { if(!s.demo) Action(Icons.Rounded.Refresh,"Tải lại tin nhắn",!busy && !s.writing) {scope.launch {load()}} else Avatar(p) }
        if(s.demo) Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center) { Text("Tin nhắn thử chỉ ở trên máy",fontSize=13.sp,color=Honey) }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=list,reverseLayout=true,contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            items(messages.asReversed(),key={it.id}) { line ->
                Row(Modifier.fillMaxWidth(),horizontalArrangement=if(line.me) Arrangement.End else Arrangement.Start) {
                    if(line.me) Spacer(Modifier.width(46.dp))
                    Column(Modifier.weight(1f,fill=false)) {
                        if(group && !line.me) Text(s.person(line.sender).name,color=Muted,fontSize=12.sp)
                        SelectionContainer { Text(line.text.ifBlank {"Khoảnh khắc"},Modifier.background(if(line.me) Honey else SurfaceShade,RoundedCornerShape(21.dp)).padding(horizontal=16.dp,vertical=12.dp),color=if(line.me) Ink else Color.White) }
                    }
                    if(!line.me) Spacer(Modifier.width(46.dp))
                }
            }
            if(busy) item { Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center) {Progress()} }
            else if(cursor!=null) item {TextButton(onClick={scope.launch {load(true)}},modifier=Modifier.fillMaxWidth()) {Text("Tin cũ hơn")}}
        }
        reply?.let { photo -> Row(Modifier.padding(horizontal=16.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
            Photo(s,photo,Modifier.size(48.dp).clip(RoundedCornerShape(12.dp)));Text("Trả lời khoảnh khắc",Modifier.weight(1f),fontSize=14.sp);Action(Icons.Rounded.Close,"Bỏ trả lời ảnh",enabled=!s.writing) { reply=null }
        } }
        if(issue.isNotEmpty()) Box(Modifier.padding(16.dp)) { Hint(issue,warning=true) }
        if(group) Box(Modifier.padding(16.dp)) {Hint("LocketQMST hiện chỉ hỗ trợ đọc tin nhắn nhóm.")}
        else Row(Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=10.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
            Field(text,{text=it},"Nhắn gì đó…",Modifier.weight(1f),lines=4,enabled=!s.writing,keyboard=KeyboardOptions(imeAction=ImeAction.Send),actions=KeyboardActions(onSend={send()}))
            if(s.writing) Progress() else Action(Icons.Rounded.ArrowUpward,"Gửi tin nhắn",enabled=text.isNotBlank() && !busy,tint=Ink,background=Honey) {send()}
        }
    }
}
