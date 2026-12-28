package app.locketqmst.mobile

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material.icons.automirrored.rounded.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import coil.ImageLoader
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private val state by viewModels<MobileState>()
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val images = remember(state.session, state.user?.id) {
                SessionImages { ImageLoader.Builder(application).diskCache(null).build() }
            }
            CompositionLocalProvider(LocalSessionImages provides images) {
                AppAppearance(window) { MobileRoot(state) }
            }
        }
    }

}

@Composable private fun MobileRoot(s:MobileState) {
    UpdatePrompt(s.updates)
    val panel = s.panels.lastOrNull()
    val focus = LocalFocusManager.current
    BackHandler(enabled=panel != null || s.tab!=Tab.HOME || s.authBusy || s.writing) {
        if (!s.authBusy && !s.writing) {
            focus.clearFocus()
            if (panel!=null) s.pop() else s.switch(Tab.HOME)
        }
    }
    LaunchedEffect(s.tab,panel) { focus.clearFocus() }
    // Reserve space for a notice below system bars, above any active panel.
    Column(Modifier.fillMaxSize().background(PageColor).safeDrawingPadding().imePadding(),horizontalAlignment=Alignment.CenterHorizontally) {
        s.notice?.let { message ->
            val manager = LocalAccessibilityManager.current
            LaunchedEffect(message) {
                val duration = if (message.length > 75) 9000L else 5000L
                delay(manager?.calculateRecommendedTimeoutMillis(duration,containsText=true,containsControls=true) ?: duration)
                if (s.notice==message) s.notice=null
            }
            NoticeCard(message,Modifier.widthIn(max=560.dp).padding(horizontal=14.dp,vertical=6.dp)) { s.notice=null }
        }
        key(s.session) {
            val holder = rememberSaveableStateHolder()
            Box(Modifier.widthIn(max=680.dp).fillMaxWidth().weight(1f).clipToBounds()) {
                // Only the top panel should be reachable through TalkBack.
                Box(Modifier.fillMaxSize().then(if (panel == null) Modifier else Modifier.clearAndSetSemantics { })) {
                    when {
                        s.launching -> Column(Modifier.align(Alignment.Center),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(24.dp)) { Brand(); Progress() }
                        s.user == null -> Welcome(s)
                        else -> Column(Modifier.fillMaxSize()) {
                            if (s.demo && s.tab != Tab.PROFILE) Row(Modifier.padding(horizontal=18.dp).fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                                Icon(Icons.Rounded.Visibility,null,tint=Honey,modifier=Modifier.size(18.dp))
                                Text(if (LocalDensity.current.fontScale >= 1.5f) "Bản thử" else "Bản thử trên máy",Modifier.weight(1f).padding(start=8.dp),fontSize=13.sp,color=Muted)
                                TextButton(onClick={ s.signOut() },enabled=!s.writing) { Text("Thoát",fontWeight=FontWeight.Bold) }
                            }
                            Box(Modifier.fillMaxWidth().weight(1f)) {
                                LaunchedEffect(s.tab,s.mine) { s.visit(s.tab) }
                                AnimatedContent(s.tab,transitionSpec={ fadeIn(tween(150)) togetherWith fadeOut(tween(90)) },label="Trang") { tab ->
                                    holder.SaveableStateProvider(tab.name) {
                                        when (tab) {
                                            Tab.HOME -> Timeline(s)
                                            Tab.FRIENDS -> Contacts(s)
                                            Tab.CAMERA -> if (s.tab==tab && panel==null) Capture(s)
                                            Tab.INBOX -> Inbox(s)
                                            Tab.NOTIFICATIONS -> ActivityList(s,standalone=true)
                                            Tab.PROFILE -> Profile(s)
                                        }
                                    }
                                }
                            }
                            if (WindowInsets.ime.getBottom(LocalDensity.current)==0) Navigation(s)
                        }
                    }
                }
                // Keep the underlying view alive so back restores focus and scroll position.
                s.panels.forEachIndexed { index,p ->
                    key(p) {
                        val visible = index==s.panels.lastIndex
                        Box(Modifier.fillMaxSize().background(PageColor).pointerInput(Unit) { detectTapGestures { focus.clearFocus() } }.then(if(visible) Modifier.semantics { isTraversalGroup=true } else Modifier.clearAndSetSemantics { })) {
                            when (p) {
                                Panel.Login -> SignIn(s)
                                Panel.Tools,Panel.Settings -> Tools(s)
                                Panel.Recipients -> Recipients(s)
                                Panel.Video -> NativeVideo(s)
                                Panel.Visits -> ProfileVisitors(s)
                                Panel.Activity -> ActivityList(s)
                                Panel.Streak -> Streak(s)
                                Panel.Rollcall -> Rollcall(s)
                                Panel.Schedule -> Schedule(s)
                                Panel.EditProfile -> EditProfile(s)
                                is Panel.ViewPhoto -> Viewer(s,p)
                                is Panel.History -> FriendHistory(s,p.friend)
                                is Panel.Dm -> Chat(s,p.route)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable internal fun NoticeCard(message:String, modifier:Modifier=Modifier, dismiss:(()->Unit)?=null) {
    val shape=RoundedCornerShape(18.dp)
    Row(modifier.fillMaxWidth().background(MaterialTheme.colorScheme.tertiaryContainer,shape).border(1.dp,Honey.copy(alpha=.28f),shape)
        .padding(start=14.dp,end=if(dismiss==null) 14.dp else 4.dp,top=4.dp,bottom=4.dp),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
        Icon(Icons.Rounded.NotificationsNone,null,Modifier.size(21.dp),tint=Honey)
        val scrolling=if(dismiss==null) Modifier else Modifier.heightIn(max=136.dp).verticalScroll(rememberScrollState())
        Text(message,Modifier.weight(1f).then(scrolling).padding(vertical=9.dp).semantics {liveRegion=LiveRegionMode.Polite},
            color=PageText,fontWeight=FontWeight.Medium,fontSize=15.sp,lineHeight=21.sp)
        if(dismiss!=null) IconButton(onClick=dismiss,modifier=Modifier.size(48.dp)) {
            Icon(Icons.Rounded.Close,"Đóng thông báo",Modifier.size(20.dp),tint=Muted)
        }
    }
}

@Composable private fun Navigation(s:MobileState) {
    val feedback = LocalHapticFeedback.current
    val density=LocalDensity.current
    val labels=density.fontScale<1.31f && LocalConfiguration.current.screenHeightDp>=450
    val shape=RoundedCornerShape(36.dp)
    Row(Modifier.fillMaxWidth().padding(horizontal=6.dp,vertical=5.dp).shadow(4.dp,shape)
        .background(ProfileSurface,shape).border(1.dp,PageText.copy(.11f),shape).padding(4.dp),
        verticalAlignment=Alignment.CenterVertically) {
        for (tab in Tab.entries.filterNot { it==Tab.INBOX }) {
            val chosen=tab==s.tab
            val camera=tab==Tab.CAMERA
            val color by animateColorAsState(if(chosen) Honey else Muted,label="Màu tab")
            val icon=when(tab) {
                Tab.HOME -> Icons.Outlined.Home
                Tab.FRIENDS -> Icons.Outlined.PeopleAlt
                Tab.CAMERA -> Icons.Outlined.PhotoCamera
                Tab.NOTIFICATIONS -> Icons.Outlined.Notifications
                Tab.PROFILE -> Icons.Outlined.FavoriteBorder
                Tab.INBOX -> Icons.AutoMirrored.Rounded.Chat
            }
            val badge=when(tab) {Tab.NOTIFICATIONS -> s.unread>0;Tab.CAMERA -> s.draft!=null || s.frames.isNotEmpty();else -> false}
            val bg by animateColorAsState(if(chosen && !camera) Honey.copy(.11f) else Color.Transparent,label="Nền tab")
            Column(Modifier.weight(1f).clip(RoundedCornerShape(30.dp)).background(bg).selectable(chosen,role=Role.Tab,onClick={
                if(!chosen) feedback.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                s.switch(tab)
            }).heightIn(min=if(labels) 56.dp else 48.dp).semantics(mergeDescendants=true) {
                contentDescription=tab.title
                if(badge) stateDescription=if(camera) "Có ảnh nháp" else "Có thông báo"
            },horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center) {
                Box(if(camera) Modifier.size(43.dp,39.dp).background(Sun,RoundedCornerShape(14.dp)) else Modifier.size(27.dp),contentAlignment=Alignment.Center) {
                    Icon(icon,null,Modifier.size(if(camera) 26.dp else 23.dp),tint=if(camera) Ink else color)
                    if(badge) Box(Modifier.align(Alignment.TopEnd).size(9.dp).background(if(camera) Ink else Honey,CircleShape))
                }
                if(labels) Text(tab.title,Modifier.clearAndSetSemantics { },fontSize=(if(LocalConfiguration.current.screenWidthDp<350) 10f else 11f).div(density.fontScale.coerceAtLeast(1f)).sp,
                    lineHeight=14.sp,maxLines=1,fontWeight=if(chosen || camera) FontWeight.Bold else FontWeight.Medium,color=if(camera) PageText else color)
            }
        }
    }
}

@Composable internal fun Brand(modifier:Modifier=Modifier) {
    Row(modifier.semantics(mergeDescendants=true) { },horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically) {
        Image(painterResource(R.drawable.brandmark),null,Modifier.size(34.dp))
        val scale=LocalDensity.current.fontScale.coerceAtLeast(1f)
        Text("LocketQMST",color=Honey,fontWeight=FontWeight.ExtraBold,fontSize=(20f/scale).sp,letterSpacing=(-.55).sp,maxLines=1)
    }
}
@Composable internal fun Action(icon:ImageVector,description:String,enabled:Boolean=true,tint:Color=PageText,
                                background:Color=SurfaceShade,click:()->Unit) {
    FilledIconButton(onClick=click,enabled=enabled,modifier=Modifier.size(48.dp),colors=IconButtonDefaults.filledIconButtonColors(
        containerColor=background,contentColor=tint,disabledContainerColor=background.copy(alpha=.55f),disabledContentColor=tint.copy(alpha=.4f))) {
        Icon(icon,description,Modifier.size(23.dp))
    }
}
@Composable internal fun Primary(title:String, enabled:Boolean=true,busy:Boolean=false,primary:Boolean=true,icon:ImageVector?=null,click:()->Unit) {
    Button(onClick=click,enabled=enabled && !busy,modifier=Modifier.fillMaxWidth().heightIn(min=55.dp),
        colors=ButtonDefaults.buttonColors(containerColor=if(primary) Sun else SurfaceShade,contentColor=if(primary) Ink else PageText)) {
        if(busy) CircularProgressIndicator(Modifier.size(23.dp),color=if(primary) Ink else Honey,strokeWidth=2.5.dp) else {
            Text(title,fontSize=16.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center)
            if(icon!=null) Icon(icon,null,Modifier.padding(start=10.dp).size(20.dp))
        }
    }
}
@Composable internal fun Progress() { CircularProgressIndicator(Modifier.size(23.dp),color=Honey,strokeWidth=2.5.dp) }
@Composable internal fun Title(text:String,modifier:Modifier=Modifier) {
    Text(text,modifier.semantics { heading() },fontSize=32.sp,lineHeight=38.sp,letterSpacing=(-.8).sp,fontWeight=FontWeight.Black)
}
@Composable internal fun Head(text:String) { Text(text,fontWeight=FontWeight.Bold,fontSize=18.sp,modifier=Modifier.semantics { heading() }) }
@Composable internal fun Hint(text:String,center:Boolean=false,warning:Boolean=false) {
    if(text.isNotBlank()) Text(text,color=if(warning) MaterialTheme.colorScheme.tertiary else Muted,fontSize=14.sp,lineHeight=20.sp,
        textAlign=if(center) TextAlign.Center else TextAlign.Start,modifier=if(warning) Modifier.semantics {liveRegion=LiveRegionMode.Polite} else Modifier)
}
@Composable internal fun Field(value:String,onChange:(String)->Unit,hint:String,modifier:Modifier=Modifier,
        disguise:Boolean=false,enabled:Boolean=true,keyboard:KeyboardOptions=KeyboardOptions.Default,actions:KeyboardActions=KeyboardActions.Default,
        lines:Int=1,leading:(@Composable ()->Unit)?=null,trailing:(@Composable ()->Unit)?=null) {
    TextField(value,onChange,modifier.fillMaxWidth().heightIn(min=56.dp),enabled=enabled,singleLine=lines==1,maxLines=lines,
        placeholder={Text(hint,color=Muted)},leadingIcon=leading,trailingIcon=trailing,
        visualTransformation=if(disguise) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions=keyboard,keyboardActions=actions,shape=RoundedCornerShape(18.dp),colors=TextFieldDefaults.colors(
            focusedContainerColor=SurfaceShade,unfocusedContainerColor=SurfaceShade,disabledContainerColor=SurfaceShade,
            focusedIndicatorColor=Color.Transparent,unfocusedIndicatorColor=Color.Transparent,disabledIndicatorColor=Color.Transparent))
}
@Composable internal fun Toolbar(s:MobileState,title:String,tail:@Composable ()->Unit={Spacer(Modifier.size(48.dp))}) {
    Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=10.dp),verticalAlignment=Alignment.CenterVertically) {
        Action(Icons.AutoMirrored.Rounded.ArrowBack,"Quay lại",!s.writing && !s.authBusy) { s.pop() }
        Text(title,Modifier.weight(1f).padding(horizontal=6.dp).semantics { heading() },textAlign=TextAlign.Center,fontSize=18.sp,fontWeight=FontWeight.Bold)
        tail()
    }
}
@Composable private fun Welcome(s:MobileState) {
    var shown by remember { mutableStateOf(false) }
    val enter by animateFloatAsState(if(shown) 1f else .94f,spring(dampingRatio=.74f),label="Bưu thiếp")
    LaunchedEffect(Unit) { shown=true }
    BoxWithConstraints(Modifier.fillMaxSize(),contentAlignment=Alignment.TopCenter) {
        val h=maxHeight
        Column(Modifier.widthIn(max=480.dp).fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min=h)
            .padding(horizontal=24.dp,vertical=12.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.SpaceBetween) {
            Row(Modifier.fillMaxWidth().padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { Brand() }
                AppearanceMenu(compact=true)
            }
            Image(painterResource(R.drawable.postcards),null,modifier=Modifier.fillMaxWidth().height((h*.39f).coerceIn(176.dp,332.dp))
                .background(Brush.radialGradient(listOf(if(LightPage) Color(0x23ffba52) else Color(0xff372141).copy(alpha=.62f),Color.Transparent),radius=with(LocalDensity.current) {215.dp.toPx()})).scale(enter))
            Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(12.dp),modifier=Modifier.padding(vertical=18.dp)) {
                Text(buildAnnotatedString { append("Mỗi ngày,\n"); withStyle(SpanStyle(color=Honey)) {append("gần nhau hơn.")} },color=PageText,fontSize=35.sp,
                    fontWeight=FontWeight.Black,lineHeight=40.sp,letterSpacing=(-1.1).sp,textAlign=TextAlign.Center)
                Text("Chia sẻ những điều nhỏ xíu trong ngày với hội bạn thân.",Modifier.widthIn(max=310.dp),fontSize=17.sp,lineHeight=23.sp,color=Muted,textAlign=TextAlign.Center)
            }
            Column(horizontalAlignment=Alignment.CenterHorizontally) {
                if(s.loginError.isNotBlank()) Hint(s.loginError,center=true,warning=true)
                val busy = "bootstrap" in s.loading || s.authBusy
                if (s.restoringSession) {
                    var confirm by remember { mutableStateOf(false) }
                    Primary("Thử kết nối lại",busy=busy,icon=Icons.Rounded.Refresh) { s.refreshSession() }
                    TextButton(onClick={confirm=true},enabled=!s.authBusy) { Text("Đăng xuất trên máy này") }
                    if (confirm) Confirm("Đăng xuất?","Bạn sẽ cần đăng nhập lại trên máy này.","Đăng xuất",{confirm=false}) {confirm=false;s.signOut()}
                } else {
                    Primary("Đăng nhập",enabled=!busy,icon=Icons.AutoMirrored.Rounded.ArrowForward) { s.loginError="";s.push(Panel.Login) }
                    TextButton(onClick=s::sample,enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)) {Text("Thử với ảnh mẫu",color=Muted,fontWeight=FontWeight.SemiBold,fontSize=15.sp)}
                }
            }
        }
    }
}
@Composable private fun SignIn(s:MobileState) {
    var id by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var visible by remember { mutableStateOf(false) }
    val next=remember { FocusRequester() }; val focus=LocalFocusManager.current
    val activity=LocalContext.current as MainActivity
    DisposableEffect(Unit) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }
    fun submit() { focus.clearFocus();s.signIn(id,password) { password="";visible=false } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=22.dp,vertical=18.dp),verticalArrangement=Arrangement.spacedBy(18.dp)) {
        Row(verticalAlignment=Alignment.CenterVertically) { Brand(Modifier.weight(1f));Action(Icons.Rounded.Close,"Đóng",!s.authBusy) {s.pop()} }
        Column(verticalArrangement=Arrangement.spacedBy(6.dp)) { Title("Chào bạn!",Modifier.padding(top=16.dp));Hint("Dùng tài khoản Locket của bạn để tiếp tục.") }
        Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("Email hoặc số điện thoại",fontWeight=FontWeight.SemiBold)
            Field(id,{id=it},"Tài khoản Locket",enabled=!s.authBusy,keyboard=KeyboardOptions(keyboardType=KeyboardType.Email,imeAction=ImeAction.Next,autoCorrectEnabled=false),actions=KeyboardActions(onNext={ next.requestFocus() }))
        }
        Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("Mật khẩu",fontWeight=FontWeight.SemiBold)
            Field(password,{password=it},"Nhập mật khẩu",Modifier.focusRequester(next),disguise=!visible,enabled=!s.authBusy,
                keyboard=KeyboardOptions(keyboardType=KeyboardType.Password,autoCorrectEnabled=false,imeAction=ImeAction.Go),actions=KeyboardActions(onGo={submit()}),trailing={
                    IconButton(onClick={visible=!visible}) {Icon(if(visible) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,if(visible) "Ẩn mật khẩu" else "Hiện mật khẩu",tint=Honey)}
                })
        }
        Hint(s.loginError,warning=true)
        Primary("Đăng nhập",busy=s.authBusy) { submit() }
        Hint("LocketQMST là ứng dụng độc lập. Thông tin đăng nhập được chuyển qua máy chủ locketqmst.vercel.app để kết nối Locket. Ứng dụng không lưu mật khẩu.")
    }
}
