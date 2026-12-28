package app.locketqmst.mobile

import android.app.Application
import android.graphics.Bitmap
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

internal enum class Tab(val title: String) { HOME("Trang chủ"), FRIENDS("Bạn bè"), CAMERA("Camera"), NOTIFICATIONS("Thông báo"), PROFILE("Cá nhân"), INBOX("Hộp thư") }
internal sealed interface Panel {
    data object Login: Panel
    data object Tools: Panel
    data object Visits: Panel
    data object Activity: Panel
    data object Settings: Panel
    data object EditProfile: Panel
    data object Streak: Panel
    data object Rollcall: Panel
    data object Schedule: Panel
    data object Recipients: Panel
    data object Video: Panel
    data class Dm(val route: ChatRoute): Panel
    data class History(val friend: Person): Panel
    data class ViewPhoto(val moment: Moment, val photos: List<Moment> = listOf(moment), val source: String? = null): Panel {
        var selected by mutableStateOf(moment.id)
    }
}
internal class MobileState(application: Application) : AndroidViewModel(application) {
    private val api = MobileApi(androidSessionJar(application))
    val updates = AppUpdates(viewModelScope)
    var restoringSession by mutableStateOf(false); private set
    var user by mutableStateOf<Person?>(null); private set
    var tab by mutableStateOf(Tab.HOME)
    val panels = mutableStateListOf<Panel>()
    var demo by mutableStateOf(false); private set
    var launching by mutableStateOf(true); private set
    var authBusy by mutableStateOf(false); private set
    var writing by mutableStateOf(false); private set
    var loginError by mutableStateOf("")
    var notice by mutableStateOf<String?>(null)
    private var timeline by mutableStateOf(TimelineData())
    val feed get() = timeline.page
    fun hasMore(key: String) = if (key == "feed") timeline.next != null else history.cursor != null
    var failedAppend by mutableStateOf(emptySet<String>()); private set
    var appending by mutableStateOf(emptySet<String>()); private set
    var history by mutableStateOf(PhotoPage()); private set
    private var historyRequestedDuringBootstrap = false
    var friends by mutableStateOf<List<Person>>(emptyList()); private set
    var invites by mutableStateOf<List<Person>>(emptyList()); private set
    var threads by mutableStateOf<List<Conversation>>(emptyList()); private set
    var streak by mutableIntStateOf(0); private set
    var shields by mutableStateOf<Int?>(null); private set
    var profileAccess by mutableStateOf(ProfileAccess()); private set
    var showBadge by mutableStateOf(false); private set
    var visits by mutableStateOf<ProfileVisits?>(null); private set
    var demoPins by mutableStateOf(emptyList<String>())
    var gold by mutableStateOf(false); private set
    var partialStreak by mutableStateOf(false); private set
    var banner by mutableStateOf(""); private set
    var liked by mutableStateOf(setOf<String>()); private set
    var loading by mutableStateOf(setOf<String>()); private set
    var complete by mutableStateOf(setOf<String>()); private set
    val errors = mutableStateMapOf<String,String>()
    val demoChat = mutableStateMapOf<String,List<ChatLine>>()
    var mine by mutableStateOf(false)
    var browse by mutableStateOf(TimelineBrowse())
    var catalog=CameraCatalog(); private set
    var frameImages=FrameImages(api::frameCookie); private set
    private var captionFlag by mutableStateOf(false)
    private var frameFlag by mutableStateOf(false)
    private var viewerFlag by mutableStateOf(false)
    val maySeeViewers get() = viewerFlag && profileAccess.valid()
    val mayStyle get()=captionFlag && profileAccess.valid()
    val mayFrame get()=frameFlag && profileAccess.valid()
    var selectedFrame by mutableStateOf<LoadedFrame?>(null)
    var boothFrame by mutableStateOf<LoadedFrame?>(null)
    var boothMode by mutableStateOf(false)
    var boothResult by mutableStateOf(false)
    var preset by mutableStateOf<CaptionPreset?>(null)
    val requiredPhotos get()=boothFrame?.item?.slots?.size ?: 4
    val frames = mutableStateListOf<Bitmap>()
    var zoom by mutableFloatStateOf(1f)
    var x by mutableFloatStateOf(0f)
    var y by mutableFloatStateOf(0f)
    var look by mutableStateOf(Look.ORIGINAL)
    fun centerPhoto() { zoom=1f; x=0f; y=0f }
    var draft by mutableStateOf<Bitmap?>(null)
    var video by mutableStateOf<VideoDraft?>(null)
    var videoCaption by mutableStateOf("")
    fun clearVideo() {
        video?.file?.delete(); video=null; videoCaption=""; selected=emptySet()
    }
    override fun onCleared() { video?.file?.delete(); super.onCleared() }
    var caption by mutableStateOf("")
    var selected by mutableStateOf(setOf<String>())
    var schedule by mutableStateOf<Instant?>(null)
    var scheduleId = UUID.randomUUID().toString(); private set
    val localPhotos = mutableStateMapOf<String,Bitmap>()
    var session by mutableIntStateOf(0); private set
    var collapseCount by mutableIntStateOf(0)
    val unread get() = invites.size + threads.sumOf { it.unread }
    init {
        updates.checkForUpdates()
        viewModelScope.launch {
            try {
                restoringSession = api.hasSession()
                if (restoringSession) restore()
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                restoringSession = true
                loginError = "Chưa mở được phiên đăng nhập trên thiết bị. Vui lòng thử lại."
            }
            finally { launching = false }
        }
    }
    fun person(id:String, fallback: Person? = null): Person = user?.takeIf { id == it.id } ?: friends.firstOrNull { it.id == id } ?: fallback ?: Person(id,"Bạn Locket")
    fun push(panel: Panel) { if (panels.lastOrNull()!=panel && !authBusy && !writing) panels.add(panel) }
    fun pop() {
        if (!writing && !authBusy && panels.isNotEmpty() && panels.removeAt(panels.lastIndex) == Panel.Video) clearVideo()
    }
    fun switch(next: Tab) { if (next == tab) collapseCount++ else tab = next }
    fun clearDraft() { selectedFrame=null; boothFrame=null; boothMode=false; boothResult=false; preset=null; frames.clear(); centerPhoto(); look=Look.ORIGINAL; draft = null; caption = ""; selected = emptySet(); schedule = null; scheduleId = UUID.randomUUID().toString() }
    private fun reset() {
        restoringSession = false
        session++; catalog=CameraCatalog(); frameImages=FrameImages(api::frameCookie); captionFlag=false; frameFlag=false; api.invalidate(); user = null; demo = false; tab = Tab.HOME; panels.clear(); loginError = ""; notice = null
        timeline = TimelineData(); viewerFlag = false; appending = emptySet(); failedAppend = emptySet(); history = PhotoPage(); historyRequestedDuringBootstrap = false
        friends = emptyList(); invites = emptyList(); threads = emptyList()
        shields=null; profileAccess=ProfileAccess(); visits=null; showBadge=false; demoPins=emptyList()
        streak = 0; partialStreak = false; gold = false; banner = ""; liked = emptySet(); loading = emptySet(); complete = emptySet(); errors.clear()
        clearVideo(); clearDraft(); localPhotos.clear(); demoChat.clear(); mine = false; browse = TimelineBrowse(); writing = false
    }
    fun handle(error: Throwable, endpoint: String? = null) {
        if (error is CancellationException) return
        val message = (error as? AppError)?.message ?: "Chưa thực hiện được. Vui lòng thử lại."
        if ((error as? AppError)?.expired == true) { reset(); loginError = message; return }
        if (endpoint != null) errors[endpoint] = message else notice = message
    }
    fun sample() {
        if (authBusy || restoringSession) return
        reset(); launching = false; demo = true; user = Person("me","Bạn","ban",localAvatar=R.drawable.pup); streak = 3
        friends = listOf(Person("an","An Nhiên","nhien.an"),Person("minh","Minh Anh","minhanh"))
        val a = Moment("sun",friends[0],"Mặt trời xuống biển rồi, còn cậu?", Instant.now().minusSeconds(612).toString(),art=R.drawable.afterglow)
        val b = Moment("hill",user!!,"Sáng nay ở trên đồi",Instant.now().minusSeconds(9400).toString(),art=R.drawable.highland)
        val c=Moment("camp",user!!,"Một đêm đầy sao",Instant.now().minusSeconds(86400).toString(),art=R.drawable.mooncamp)
        val d=Moment("sea",user!!,"Chiều trên biển",Instant.now().minusSeconds(172800).toString(),art=R.drawable.afterglow)
        val second = Moment("evening",friends[1],"Dưới bầu trời đầy sao",Instant.now().minusSeconds(3600).toString(),art=R.drawable.mooncamp)
        timeline = TimelineData(PhotoPage(listOf(a,second,b,c,d),loaded=true)); history = PhotoPage(listOf(b,c,d),loaded=true)
        shields=2; demoPins=listOf("hill"); visits=ProfileVisits(1,listOf(ProfileVisit("an",a.date)),System.currentTimeMillis())
        demoChat["an"] = listOf(ChatLine("sample","Hôm nay trời đẹp ghê!",false))
        threads = listOf(Conversation("demo","an","Hôm nay trời đẹp ghê!",a.date)); complete = setOf("friends","friend-requests","conversations")
    }
    fun signIn(identifier: String, password: String, clearPassword: () -> Unit) {
        if (authBusy || restoringSession || user != null) return
        if (identifier.isBlank() || password.isEmpty()) { loginError = "Nhập tài khoản và mật khẩu để tiếp tục."; return }
        authBusy = true; loginError = ""
        viewModelScope.launch {
            try {
                val current = api.request("session")
                if (!current.optBoolean("authenticated")) {
                    val data = api.request("login",json("identifier" to identifier.trim(),"password" to password))
                    val me = Person(data.obj("user"))
                    if (!data.optBoolean("authenticated") || me.id.isBlank()) throw AppError("Chưa xác nhận được đăng nhập.")
                    user = me; gold = data.str("membershipTier") in setOf("gold","diamond"); panels.clear()
                }
                clearPassword(); restore()
            } catch (e:Exception) { loginError = (e as? AppError)?.message ?: "Chưa đăng nhập được. Hãy thử lại." }
            finally { authBusy = false; clearPassword() }
        }
    }
    fun signOut() {
        if (writing || authBusy) return
        if (demo) { reset(); return }
        authBusy = true
        reset()
        launching = true
        viewModelScope.launch {
            val revoke = try { api.clear() }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                restoringSession = true
                loginError = "Chưa thể xóa phiên trên thiết bị. Hãy thử đăng xuất lại."
                return@launch
            } finally { authBusy = false; launching = false }
            val tick = session
            if (!revoke() && session == tick && user == null && !authBusy && panels.isEmpty()) {
                loginError = "Đã gỡ tài khoản khỏi máy. Chưa xác nhận đăng xuất trên máy chủ."
            }
        }
    }
    fun refreshSession() { if (!authBusy) viewModelScope.launch { restore() } }
    suspend fun refreshBanner() {
        val tick = session
        if (demo || user == null || "banner" in loading) return
        loading += "banner"
        try {
            val data = request("system-banner")
            if (session == tick && data.opt("enabled") is Boolean) {
                banner = if (data.optBoolean("enabled")) data.str("message").trim() else ""
            }
        } catch (cancelled:CancellationException) { throw cancelled }
        catch (_:Exception) { /* Keep the last confirmed announcement on connection loss. */ }
        finally { if (session==tick) loading -= "banner" }
    }
    private suspend fun restore() {
        if (demo || "bootstrap" in loading) return
        val tick = session; loading += "bootstrap"
        try {
            // Restore the account before the feed, history and streak are ready.
            if (restoringSession && user == null) {
                val current = api.request("session")
                if (tick != session) return
                if (!current.optBoolean("authenticated")) { reset(); return }
                val me = Person(current.obj("user"))
                if (me.id.isBlank()) throw AppError("Chưa tải được hồ sơ.")
                if (shouldOpenCamera(getApplication())) tab = Tab.CAMERA
                user = me; gold = current.str("membershipTier") in setOf("gold","diamond")
                profileAccess = ProfileAccess.read(current)
                val features = current.obj("features")
                captionFlag = features.optBoolean("fancyCaptions")
                viewerFlag = features.optBoolean("momentViewers")
                frameFlag = features.optBoolean("photoboothFrames")
                loginError = ""; restoringSession = false; launching = false
            }
            val raw = api.request(OWNER_BOOTSTRAP); if (tick != session) return
            if (raw.optBoolean("authenticated")) {
                val person = Person(raw.obj("user")); if (person.id.isBlank()) throw AppError("Chưa tải được hồ sơ.")
                if (user != null && user?.id != person.id) { reset(); launching = true; refreshSession(); return }
                gold = raw.str("membershipTier") in setOf("gold","diamond"); streak = raw.obj("streak").optInt("currentCount",0)
                partialStreak=raw.obj("streak").optBoolean("isPartial")
                shields=raw.obj("streak").obj("shield").countOrNull("remaining")
                profileAccess=ProfileAccess.read(raw)
                captionFlag=raw.obj("features").opt("fancyCaptions")==true
                viewerFlag=raw.obj("features").opt("momentViewers")==true
                frameFlag=raw.obj("features").opt("photoboothFrames")==true
                if(!profileAccess.valid()) { showBadge=false; visits=visits?.copy(people=emptyList()); complete -= "profile-preferences" }
                val info = raw.obj("system").obj("banner"); banner = if (info.optBoolean("enabled")) info.str("message") else ""
                raw.optJSONObject("feed")?.let { timeline = TimelineData.latest(it); errors.remove("feed"); failedAppend -= "feed" }
                history.bootstrapHistory(raw.obj("history"), person.id, "history" in loading)?.let {
                    history = it; errors.remove("history"); failedAppend -= "history"
                }
                restoringSession = false
                user = person; loginError = ""; if (panels.lastOrNull() is Panel.Login) panels.clear()
                if (!feed.loaded) load("feed",force=true)
            } else if (user != null || restoringSession) { reset(); loginError = "Phiên đăng nhập đã kết thúc." } else loginError = ""
        } catch (e:Exception) {
            if (session != tick || e is CancellationException) return
            if ((e as? AppError)?.expired == true) handle(e)
            else if (user == null) loginError = (e as? AppError)?.message ?: "Chưa tải được tài khoản." else {
                handle(e)
                if (!feed.loaded && user!=null) load("feed",force=true)
            }
        } finally {
            if (tick == session) {
                loading -= "bootstrap"; launching = false
                if (historyRequestedDuringBootstrap) {
                    historyRequestedDuringBootstrap = false
                    if (!history.loaded) load("history")
                }
                if (tab==Tab.PROFILE && user!=null) loadBadge(false)
            }
        }
    }
    suspend fun request(endpoint:String,body:JSONObject?=null):JSONObject {
        if (demo || user == null) throw AppError("Đăng nhập để sử dụng tính năng này.")
        return api.request(endpoint,body)
    }
    suspend fun load(key:String, force:Boolean=false, more:Boolean=false) {
        if (user==null || demo || key in loading || "bootstrap" in loading && !force && key == "feed") return
        if (key == "history" && "bootstrap" in loading && !force && !more) {
            historyRequestedDuringBootstrap = true
            return
        }
        val owner=user?.id?.takeIf {it.isNotBlank()} ?: return
        val page = if (key == "feed") feed else history
        val isPage = key == "feed" || key == "history"
        if (!force && !more && (if (isPage) page.loaded else key in complete)) return
        if (more && !hasMore(key)) return
        val tick = session; loading += key; errors.remove(key)
        failedAppend -= key
        if (more) appending += key
        try {
            if (key == "feed") {
                val initial = timeline
                val result = if (more) initial.append { path ->
                    if (session != tick || user?.id != owner || timeline !== initial) throw CancellationException()
                    request(path)
                } else TimelineData.latest(request(TimelineRequest().endpoint))
                if (session == tick && user?.id == owner && timeline === initial) timeline = result
                return
            }
            val suffix = if (key == "history") "?limit=30&userId=" + encode(owner) +
                (if (more) "&cursor=" + encode(page.cursor!!) else "") else ""
            val raw = request(key+suffix); if (session != tick || user?.id!=owner) return
            when(key) {
                "history" -> history=history.applyResponse(raw,more,authorID=owner)
                "friends" -> friends=raw.rows(key).map(::Person).filter { it.id.isNotBlank() }.distinctBy { it.id }
                "friend-requests" -> invites=raw.rows("incoming").map(::Person).filter { it.id.isNotBlank() }.distinctBy { it.id }
                "conversations" -> threads=raw.rows(key).map(::Conversation).distinctBy { it.id }
            }
            complete += key
        } catch (e:Exception) {
            if (tick == session && e !is CancellationException) {
                if (more) failedAppend += key
                handle(e,key)
            }
        }
        finally { if (tick==session) { loading -= key; appending -= key } }
    }
    fun refresh(key:String, more:Boolean=false) { viewModelScope.launch { load(key,force=true,more=more) } }
    fun visit(page:Tab, force:Boolean=false) {
        if (user==null || demo) return
        viewModelScope.launch {
            when(page) {
                Tab.HOME -> { load(if (mine) "history" else "feed",force); if(force) refreshBanner() }
                Tab.FRIENDS -> { load("friends",force); load("friend-requests",force) }
                Tab.INBOX -> { load("conversations",force); load("friends"); load("friend-requests",force) }
                Tab.PROFILE -> {
                    load("history",force); load("friends")
                    loadBadge(force)
                }
                Tab.NOTIFICATIONS -> if(force) { refreshBanner(); load("friend-requests",true); load("conversations",true) }
                Tab.CAMERA -> if (draft != null) load("friends")
            }
        }
    }
    private suspend fun loadBadge(force:Boolean) {
        val owner=user?.id ?: return
        val key="profile-preferences"
        if(demo || !profileAccess.valid() || key in loading || (!force && key in complete)) return
        val tick=session; loading += key
        try {
            val raw=request(key)
            if(tick==session && user?.id==owner && profileAccess.valid()) {
                showBadge=raw.str("user_id")==owner && raw.opt("show_gold_badge")==true
                complete += key
            }
        } catch(e:Exception) { if(tick==session && (e as? AppError)?.expired==true) handle(e) }
        finally { if(tick==session) loading -= key }
    }
    // Views are optional and read only when the owner opens the detail panel.
    suspend fun loadVisits(force:Boolean=false) {
        val owner=user?.id ?: return
        val key="profile-views"
        if(demo || key in loading || (!force && visits?.fresh(System.currentTimeMillis())==true)) return
        val tick=session; loading += key; errors.remove(key)
        try {
            val raw=request(key)
            if(tick!=session || user?.id!=owner) return
            visits=profileVisits(raw,profileAccess.valid(),System.currentTimeMillis()) ?: throw AppError("Chưa đọc được lượt xem hồ sơ.")
        } catch(e:Exception) { if(tick==session) handle(e,key) }
        finally { if(tick==session) loading -= key }
    }
    fun write(onError:(String)->Unit={ notice=it }, task:suspend ()->Unit) {
        if (writing || authBusy) return
        val tick = session; writing = true
        viewModelScope.launch {
            try { task() } catch(e:Exception) {
                if (tick == session && e !is CancellationException) {
                    if ((e as? AppError)?.expired == true) handle(e) else onError((e as? AppError)?.message ?: "Không thể xác nhận. Kiểm tra trước khi gửi lại.")
                }
            } finally { if (tick == session) writing = false }
        }
    }
    fun setBadge(visible:Boolean) = write {
        val owner = user?.id ?: return@write
        if(!profileAccess.valid() || "profile-preferences" in loading) return@write
        val row = request("profile-preferences", json("show_gold_badge" to visible))
        if (row.str("user_id") != owner || row.opt("show_gold_badge") != visible) throw AppError("Chưa xác nhận được thay đổi huy hiệu.")
        if (owner == user?.id && profileAccess.valid()) showBadge=visible
    }
    fun protectYesterday() = write {
        if(!profileAccess.valid() || (shields ?: 0) < 1) return@write
        val result = request("streak-shield/restore",JSONObject())
        val remaining = result.countOrNull("remaining")
        if(remaining == null || result.str("protectedDay").isEmpty()) throw AppError("Chưa xác nhận được ngày bảo vệ.")
        shields=remaining
        notice="Đã bảo vệ chuỗi QMST ngày hôm qua."
        refreshSession()
    }
    fun react(moment:Moment) {
        if (moment.id in liked || moment.author.id==user?.id) return
        write {
            if (!demo) {
                val raw=request("reaction",json("momentId" to moment.id,"reaction" to "❤️"))
                if (!raw.optBoolean("reacted") || raw.str("momentId")!=moment.id) throw AppError("Chưa xác nhận được cảm xúc.")
            }
            liked += moment.id
        }
    }
    fun friendship(p:Person,action:String,done:()->Unit={}) = write {
        val raw=request("friend-action",json("userId" to p.id,"action" to action))
        if (!raw.optBoolean("updated") || raw.str("userId")!=p.id) throw AppError("Chưa xác nhận được thay đổi.")
        if (action=="accept") { invites = invites.filterNot { it.id == p.id }; refresh("friends"); notice = "Đã kết bạn với "+p.name }
        done()
    }
    fun finishPanel() { if (panels.isNotEmpty()) panels.removeAt(panels.lastIndex) }
    fun updatedProfile(profile: Person) { if (profile.id == user?.id) user = profile }
    fun openChat(peer:Person, reply:Moment?=null, id:String?=null) = push(Panel.Dm(ChatRoute(peer,id ?: threads.firstOrNull { it.peer==peer.id }?.id,reply)))
    fun sentChat(p:Person,thread:String,body:String) {
        threads = listOf(Conversation(thread,p.id,body,Instant.now().toString())) + threads.filterNot { it.id==thread }
    }
    fun publishVideo() {
        val source = video ?: return
        if (demo || panels.lastOrNull() != Panel.Recipients) return
        val recipients = selected.toList()
        val caption = videoCaption
        val tick = session
        write {
            if (!friends.map { it.id }.containsAll(recipients)) throw AppError("Kiểm tra lại danh sách người nhận.")
            postNativeVideo(source, caption, recipients, send = { path, body ->
                if (session != tick || video !== source) throw CancellationException()
                request(path,body)
            })
            if (session == tick) {
                clearVideo(); panels.clear(); mine=false; tab=Tab.HOME; collapseCount++
                notice="Đã gửi video!"; history=history.copy(loaded=false); refreshSession()
            }
        }
    }
    fun publish() {
        val source = draft ?: return
        val recipients = selected.toList(); val date = schedule; val body = caption
        val cropZoom=zoom;val cropX=x;val cropY=y;val filter=look
        val chosen=preset;val frame=selectedFrame;val multi=boothFrame
        write {
            if (recipients.isEmpty() || !friends.map { it.id }.containsAll(recipients)) throw AppError("Chọn ít nhất một người bạn.")
            if (body.codePointCount(0,body.length)>200) throw AppError("Chú thích tối đa 200 ký tự.")
            if(!demo && !mayFrame && (frame!=null || multi!=null)) throw AppError("Quyền dùng khung đã thay đổi. Chọn lại khung hoặc gỡ khung trước khi gửi.")
            if(!demo && !mayStyle && chosen?.basic==false) throw AppError("Chọn lại caption phù hợp với tài khoản.")
            val styled=if(date==null && mayStyle) chosen?.style(body) else null
            val prepared = withContext(Dispatchers.Default) {
                val pixels=framePhoto(square(source,1080,filter,cropZoom,cropX,cropY),frame)
                if(styled==null) flattenCaption(pixels,chosen,body) else pixels
            }
            if (demo) {
                val id=UUID.randomUUID().toString(); val post=Moment(id,user!!,body,Instant.now().toString())
                localPhotos[id]=prepared
                if (localPhotos.size>8) history.items.lastOrNull { it.id in localPhotos }?.let { localPhotos.remove(it.id) }
                timeline=TimelineData(feed.copy(items=listOf(post)+feed.items.filter { it.id in localPhotos || it.art!=0 }))
                history=history.copy(items=listOf(post)+history.items.filter { it.id in localPhotos || it.art!=0 })
                demoPins=demoPins.filter { pin -> history.items.any { it.id==pin } }
                notice="Đã thêm vào bản thử trên máy."
            } else {
                val image = withContext(Dispatchers.Default) { jpeg(prepared) }
                if (date != null) {
                    if (date <= Instant.now() || date > Instant.now().plusSeconds(604800)) throw AppError("Chọn thời điểm trong 7 ngày tới.")
                    val result=request("scheduled-posts",json("requestId" to scheduleId,"images" to JSONArray().put(json("image" to image,"caption" to body)),"recipients" to JSONArray(recipients),"startAt" to date.toString(),"intervalMinutes" to 5))
                    if (result.rows("jobs").isEmpty()) throw AppError("Chưa xác nhận lịch. Kiểm tra trước khi thử lại.")
                    notice="Đã hẹn giờ đăng ảnh."
                } else {
                    val result=request("locket/post-moment",json("image" to image,"caption" to body,"recipients" to JSONArray(recipients),"captionStyle" to styled))
                    if (!result.optBoolean("published") || result.str("id").isBlank()) throw AppError("Chưa xác nhận đăng ảnh. Kiểm tra trước khi gửi lại.")
                    notice=result.str("sessionWarning").ifBlank { "Đã gửi khoảnh khắc!" }
                    history=history.copy(loaded=false); refreshSession()
                }
            }
            clearDraft(); panels.clear(); mine=false; tab=Tab.HOME; collapseCount++
        }
    }
}
