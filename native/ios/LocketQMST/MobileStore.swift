import SwiftUI
import UIKit

@MainActor final class MobileStore: ObservableObject {
    enum Tab: Int, CaseIterable {
        case home, friends, camera, inbox, profile, notifications
        var title: String { ["Trang chủ", "Bạn bè", "Camera", "Hộp thư", "Cá nhân", "Thông báo"][rawValue] }
        var symbol: String { ["house", "person.2", "camera", "bubble.left.and.bubble.right", "heart", "bell"][rawValue] }
    }
    @Published var tab: Tab = .home
    @Published var user: Person?
    @Published var isDemo = false
    @Published var launching = true
    @Published var restoreFailed = false
    @Published var signingIn = false
    @Published var signingOut = false
    @Published var loginMessage = ""
    @Published var showLogin = false
    @Published var toast: String?
    @Published var feed = PageData()
    @Published var history = PageData()
    @Published var timelineFilter: TimelineFilter = .latest
    @Published var momentSearch = MomentSearch()
    @Published private var viewerFeature = false
    var canReadViewers: Bool { viewerFeature && profileAccess.valid() && !isDemo && !signingOut }
    var timeline: PageData { timelineFilter == .mine ? history : feed }
    var visibleTimeline: PageData { momentSearch.results(in:timeline,owner:user,friends:friends) }
    var canPrefetchMoments: Bool { momentSearch.allowsPrefetch && hasMoreMoments }
    var hasMoreMoments: Bool { timelineFilter == .mine ? history.cursor != nil : feed.nextFeedPage != nil }
    @Published var streak = 0
    @Published var shields:Int?
    @Published var profileAccess = ProfileAccess()
    @Published var showBadge = false
    @Published var profileVisits:ProfileVisits?
    @Published var savedPins = [String]()
    @Published var gold = false
    @Published var banner = ""
    @Published var friends = [Person]()
    @Published var requests = [Person]()
    @Published var conversations = [ContactThread]()
    @Published var demoMessages = [String:[ChatLine]]()
    @Published var extra: ExtraPage?
    @Published var partialStreak = false
    @Published var hearts = Set<String>()
    @Published var loading = Set<String>()
    @Published var errors = [String:String]()
    @Published var completed = Set<String>()
    @Published var draft: UIImage?
    @Published var draftCaption = ""
    @Published var draftPreset:CaptionPreset?
    @Published var usedFrame = false
    @Published private var cameraFlags = (captions:false,frames:false)
    var mayStyle:Bool { cameraFlags.captions && profileAccess.valid() }
    var mayFrame:Bool { cameraFlags.frames && profileAccess.valid() }
    private var cameraCache = [String:(date:Date,raw:Object)]()
    private var frameImages = NSCache<NSString,UIImage>()
    func library(_ path:String) async throws -> Object {
        guard !isDemo, user != nil, !signingOut, (path == "creative-content" ? (mayStyle || mayFrame):mayFrame) else { throw CancellationError() }
        if let entry=cameraCache[path], (0..<300).contains(Date().timeIntervalSince(entry.date)) {return entry.raw}
        let owner=sessionNumber
        let data=try await request(path)
        try Task.checkCancellation()
        guard owner==sessionNumber else {throw CancellationError()}
        cameraCache[path]=(Date(),data)
        return data
    }
    func frameImage(_ item:CameraFrame,small:Bool) async throws -> UIImage {
        let owner=sessionNumber
        let key=(item.cacheID+(small ? "-thumb":"-art")) as NSString
        guard user != nil, !signingOut, isDemo ? !item.localArt.isEmpty:mayFrame else {throw CancellationError()}
        if let result=frameImages.object(forKey:key) { return result }
        let edge = small ? 200:1080
        let image:UIImage?
        if let design = item.community {
            image = FrameComposer.draw(design,side:CGFloat(edge))
        } else {
            let data:Data
            if isDemo {
                guard let bytes=Data(base64Encoded:item.localArt) else {throw MobileFailure("Chưa mở được khung mẫu.")}
                data=bytes
            } else {
                let path=small ? item.thumb:item.image
                guard CameraFrame.allowed(path,booth:item.booth) else {throw MobileFailure("Đường dẫn khung chưa hợp lệ.")}
                data=try await api.frameData(path,booth:item.booth)
            }
            image=await Task.detached(priority:small ? .utility:.userInitiated) { FrameComposer.decode(data,edge:edge) }.value
        }
        try Task.checkCancellation()
        guard owner==sessionNumber, isDemo || mayFrame else {throw CancellationError()}
        guard let result=image else {throw MobileFailure("Chưa đọc được ảnh khung.")}
        frameImages.totalCostLimit=10*1024*1024
        frameImages.setObject(result,forKey:key,cost:Int(result.size.width*result.size.height*4))
        return result
    }
    @Published var draftPeople = Set<String>()
    @Published var draftDate: Date?
    @Published var faces = [String: UIImage]()
    @Published var preview: Moment?
    @Published var chat: ChatRoute?
    @Published var writing = false
    @Published var sessionNumber = 0
    private let launchedAt = Date()
    private let api = MobileAPI()
    init() {
        // Some background reads intentionally ignore their network errors. A
        // confirmed revocation must still remove the account and all private UI.
        api.onExpired = { [weak self] message in
            self?.endSession()
            self?.launching = false
            self?.loginMessage = message
        }
    }
    private var didStart = false
    private var historyRequestedDuringBootstrap = false
    private var historyRevision = 0
    private var toastTask: Task<Void,Never>?
    private var scheduleId = UUID().uuidString
    var unread: Int { requests.count + conversations.reduce(0) { $0 + $1.unread } }
    func person(_ id: String, fallback: Person? = nil) -> Person {
        if let me = user, id == me.id { return me }
        return friends.first { $0.id == id } ?? fallback ?? Person(["id":id])
    }
    func notice(_ message: String) {
        toastTask?.cancel(); toast = message
        if UIAccessibility.isVoiceOverRunning {
            UIAccessibility.post(notification:.announcement,argument:message)
            return
        }
        // Keep long or enlarged messages available while the user reads or scrolls.
        if message.count > 140 || UIApplication.shared.preferredContentSizeCategory.isAccessibilityCategory { return }
        let seconds: UInt64 = message.count > 75 ? 10 : 5
        toastTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: seconds * 1_000_000_000)
            if !Task.isCancelled { self?.toast = nil }
        }
    }
    func clearDraft() {
        draft = nil; draftCaption = ""; draftPreset = nil; usedFrame = false; draftPeople = []; draftDate = nil; scheduleId = UUID().uuidString
    }
    private func endSession() {
        reset()
        TemporaryMedia.clearSession(launchedAt:launchedAt)
    }
    private func reset() {
        sessionNumber += 1; cameraCache.removeAll(); frameImages.removeAllObjects(); cameraFlags=(false,false); api.invalidate(); user = nil; isDemo = false; tab = .home
        feed = PageData(); history = PageData(); timelineFilter = .latest; viewerFeature = false
        momentSearch = MomentSearch()
        historyRequestedDuringBootstrap = false
        shields = nil; profileAccess = ProfileAccess(); showBadge = false; profileVisits = nil; savedPins = []
        streak = 0; gold = false; banner = ""
        friends = []; requests = []; conversations = []; hearts = []; errors = [:]; completed = []; loading = []
        clearDraft(); faces = [:]; demoMessages = [:]; extra = nil; partialStreak = false; chat = nil; preview = nil; writing = false
        toastTask?.cancel(); toast = nil; showLogin = false; loginMessage = ""; restoreFailed = false
    }
    func start() async {
        guard !didStart else { return }; didStart = true
        #if DEBUG && targetEnvironment(simulator)
        if let value = ProcessInfo.processInfo.environment["QMST_SCREEN"] {
            if value == "welcome" { launching = false; return }
            if value == "login" { launching = false; showLogin = true; return }
            if value == "gallery" || value == "search" {
                demo()
                momentSearch = MomentSearch(expanded:value == "search",grid:true,query:value == "search" ? "bien" : "",period:.week)
                if value == "gallery" { momentSearch.clear() }
                return
            }
            if ["notice","notice-sheet","banner"].contains(value) {
                demo()
                if value == "notice-sheet" { extra = .activity }
                if value == "banner" {
                    banner = "Bạn có thể xem thông báo, lời mời kết bạn và cảm xúc mới ngay tại nút chuông ở thanh dưới."
                } else { toast = "Đã thêm vào bản thử trên máy." }
                return
            }
            if ["ptb","ptb-preview","ptb-result","captions","frames","editor","recipients","chat","viewer","streak","rollcall","activity","profile","mine","story","recap","visits","pinned","byday","profile-tools","verify"].contains(value) {
                demo()
                if value == "verify" { await simulatorChecks(); return }
                if ["story","recap","visits","pinned","byday","profile-tools"].contains(value) { tab = .profile }
                if value == "mine" { timelineFilter = .mine }
                if ["ptb","ptb-preview","ptb-result"].contains(value) { tab = .camera }
                if ["editor","recipients","captions","frames"].contains(value) {
                    tab = .camera; draft = UIImage(named:"afterglow"); draftCaption = "Nắng cuối ngày ☀️"; draftPeople = ["an"]
                }
                if value == "chat", let friend = friends.first { openChat(friend,reply:feed.items.first) }
                if value == "viewer" { preview = feed.items.first }
                if value == "streak" { extra = .streak }
                if value == "rollcall" { extra = .rollcall }
                if value == "activity" { extra = .activity }
                if value == "profile" { extra = .edit }
                return
            }
            if let index = Int(value), let screen = Tab(rawValue:index) { demo(); tab = screen; return }
        }
        #endif
        await resumeSession()
    }
    func resumeSession() async {
        guard user == nil, !signingIn, !signingOut, !loading.contains("session") else { return }
        let tick = sessionNumber
        launching = true; restoreFailed = false; loginMessage = ""; loading.insert("session")
        defer {
            if sessionNumber == tick { loading.remove("session"); launching = false }
        }
        do {
            guard let result = try await api.resumeSession(), sessionNumber == tick else { return }
            if shouldOpenCamera() { tab = .camera }
            enterAccount(result)
            await restore()
        } catch {
            guard sessionNumber == tick else { return }
            restoreFailed = true; loginMessage = error.localizedDescription
        }
    }
    private func enterAccount(_ raw: Object) {
        let profile = Person(raw.object("user"))
        user = profile; gold = ["gold","diamond"].contains(raw.text("membershipTier"))
        profileAccess = ProfileAccess(raw)
        viewerFeature = raw.object("features").flag("momentViewers")
        cameraFlags = (raw.object("features").flag("fancyCaptions"),raw.object("features").flag("photoboothFrames"))
        if profileAccess.valid() {
            savedPins = ProfilePins.read(UserDefaults.standard.stringArray(forKey:"qmst.pins."+profile.id) ?? [])
        } else { clearGoldProfile() }
        launching = false; showLogin = false; loginMessage = ""
        if api.persistenceFailed && toast == nil {
            notice("Chưa lưu được phiên vào Chuỗi khóa. Bạn có thể cần đăng nhập lại khi mở ứng dụng.")
        }
    }
    func restore() async {
        guard user != nil, !isDemo, !loading.contains("bootstrap") else { return }
        let tick = sessionNumber
        loading.insert("bootstrap")
        var revision: Int
        repeat {
            revision = historyRevision
            await fetchBootstrap(tick, revision:revision)
        } while sessionNumber == tick && revision != historyRevision
        guard sessionNumber == tick else { return }
        loading.remove("bootstrap"); launching = false
        // A tab can appear while bootstrap is suspended. Only fetch a pending
        // first page if the server did not provide a usable one.
        if historyRequestedDuringBootstrap {
            historyRequestedDuringBootstrap = false
            if !history.loaded { await load("history") }
        }
        if tab == .profile { await loadBadge() }
    }
    private func fetchBootstrap(_ tick: Int, revision: Int) async {
        do {
            let raw = try await api.request("bootstrap",query:["history":"mine"])
            guard sessionNumber == tick, revision == historyRevision else { return }
            let profile = Person(raw.object("user"))
            guard profile.id == user?.id else { throw MobileFailure("Chưa đọc được hồ sơ.") }
            enterAccount(raw)
            streak = raw.object("streak").int("currentCount")
            partialStreak = raw.object("streak").flag("isPartial")
            shields = raw.object("streak").object("shield").countOrNil("remaining")
            let announcement = raw.object("system").object("banner")
            banner = announcement.flag("enabled") ? announcement.text("message") : ""
            if let page = history.bootstrapHistory(raw.object("history"), owner:profile.id, inFlight:loading.contains("history")) {
                history = page
                errors.removeValue(forKey:"history")
            }
            if raw["feed"] is Object, (try? feed.applyFeed(raw.object("feed"))) != nil {
                errors.removeValue(forKey:"feed")
            }
            if !feed.loaded { await load("feed") }
            if momentSearch.allowsPrefetch && feed.items.isEmpty && feed.nextFeedPage != nil { await load("feed",more:true) }
        } catch {
            if sessionNumber != tick || revision != historyRevision { return }
            handle(error)
            if !feed.loaded && tab == .home { await load("feed") }
        }
    }
    func signIn(_ identifier: String, password: String) async {
        guard !signingIn, !signingOut, !launching, !restoreFailed, user == nil else { return }
        guard !identifier.clean.isEmpty && !password.isEmpty else { loginMessage = "Nhập tài khoản và mật khẩu để tiếp tục."; return }
        let tick = sessionNumber
        signingIn = true; loginMessage = ""; defer { signingIn = false }
        do {
            let current = try await api.request("session")
            guard sessionNumber == tick, !current.flag("authenticated") else { return }
            let result = try await api.request("login", body:["identifier":identifier.clean, "password":password])
            guard sessionNumber == tick else { return }
            enterAccount(result)
            Task { if self.sessionNumber == tick { await self.restore() } }
        } catch { if sessionNumber == tick { loginMessage = error.localizedDescription } }
    }
    func signOut() async {
        guard !writing, !signingOut else { return }
        if isDemo { endSession(); return }
        signingOut = true
        let revoke = api.clear()
        endSession(); launching = false; signingOut = false
        let tick = sessionNumber
        let confirmed = await revoke()
        if !confirmed, sessionNumber == tick, user == nil, !showLogin, !signingIn {
            loginMessage = "Đã gỡ tài khoản khỏi máy. Chưa xác nhận đăng xuất trên máy chủ."
        }
    }
    func demo() {
        guard !signingIn, !signingOut else { return }
        reset(); isDemo = true; launching = false
        user = Person(["id":"me","name":"Bạn","username":"ban"])
        user?.localAvatar = "pup"
        friends = [Person(["id":"an","name":"An Nhiên","username":"nhien.an"]), Person(["id":"minh","name":"Minh Anh","username":"minhanh"])]
        let iso = ISO8601DateFormatter()
        let a = Moment(["id":"sun", "userId":"an", "userName":"An Nhiên", "caption":"Mặt trời xuống biển rồi, còn cậu?", "createdAt":iso.string(from:Date().addingTimeInterval(-612))],art:"afterglow")
        let b = Moment(["id":"hill", "userId":"me", "userName":"Bạn", "caption":"Sáng nay ở trên đồi", "createdAt":iso.string(from:Date().addingTimeInterval(-9400))],art:"highland")
        let c = Moment(["id":"camp","userId":"me","userName":"Bạn","caption":"Một đêm đầy sao","createdAt":iso.string(from:Date().addingTimeInterval(-86400))],art:"mooncamp")
        let d = Moment(["id":"sea","userId":"me","userName":"Bạn","caption":"Chiều trên biển","createdAt":iso.string(from:Date().addingTimeInterval(-172800))],art:"afterglow")
        let e = Moment(["id":"walk","userId":"minh","userName":"Minh Anh","caption":"Cùng đi dạo nhé!","createdAt":iso.string(from:Date().addingTimeInterval(-3600))],art:"mooncamp")
        feed = PageData(items:[a,e,b,c,d],loaded:true); history = PageData(items:[b,c,d],loaded:true)
        shields = 2; savedPins = ["hill"]
        profileVisits = ProfileVisits(["count":1,"viewers":[["id":"an","viewedAt":a.date]]],canSeePeople:true)
        demoMessages["an"] = [ChatLine(["id":"sample","text":"Hôm nay trời đẹp ghê!"])]
        conversations = [ContactThread(["id":"demo", "peerId":"an", "lastMessage":"Hôm nay trời đẹp ghê!", "updatedAt":a.date])]
        completed = ["friends", "friend-requests", "conversations"]; streak = 3
    }
    func handle(_ error: Error, key: String? = nil) {
        if error is CancellationError { return }
        if (error as? MobileFailure)?.expired == true { return } // Handled by api.onExpired.
        if let key = key { errors[key] = error.localizedDescription } else { notice(error.localizedDescription) }
    }
    func request(_ endpoint: String, query: [String:String] = [:], body: Object? = nil) async throws -> Object {
        guard !isDemo, user != nil, !signingOut else { throw MobileFailure("Đăng nhập để dùng tính năng này.") }
        return try await api.request(endpoint,query:query,body:body)
    }
    func load(_ key: String, force: Bool = false, more: Bool = false) async {
        guard let owner = user?.id, !owner.isEmpty, !isDemo, !signingOut, !loading.contains(key) else { return }
        let data = key == "feed" ? feed : history
        let filter = TimelineFilter(rawValue:key)
        if !force && !more && (filter != nil ? data.loaded : completed.contains(key)) { return }
        if key == "history" && !force && !more && loading.contains("bootstrap") {
            historyRequestedDuringBootstrap = true
            return
        }
        if more && (key == "feed" ? data.nextFeedPage == nil : data.cursor == nil) { return }
        let tick = sessionNumber, revision = historyRevision
        func isCurrent() -> Bool { tick == sessionNumber && (filter == nil || revision == historyRevision) }
        loading.insert(key); errors.removeValue(forKey:key)
        defer { if isCurrent() { loading.remove(key) } }
        do {
            if key == "feed" {
                // The first archive pages can overlap the latest feed. Skip
                // duplicates without unbounded fetching or clearing older rows.
                let initialCount = more ? feed.items.count : 0
                var next = more ? feed.nextFeedPage : FeedRequest()
                for _ in 0..<4 {
                    guard let page = next else { break }
                    let raw = try await request(page.source.rawValue,query:page.query)
                    guard isCurrent(), owner == user?.id else { return }
                    try feed.applyFeed(raw,request:page)
                    if feed.items.count > initialCount { break }
                    next = feed.nextFeedPage
                }
                return
            }
            let params = filter?.query(owner:owner, cursor:more ? data.cursor : nil) ?? [:]
            let raw = try await request(key,query:params)
            guard isCurrent(), owner == user?.id else { return }
            switch key {
            case "history": try history.apply(raw,more:more,authorID:owner)
            case "friends": friends = raw.rows("friends").map(Person.init).filter { !$0.id.isEmpty }
            case "friend-requests": requests = raw.rows("incoming").map(Person.init).filter { !$0.id.isEmpty }
            case "conversations": conversations = raw.rows("conversations").map(ContactThread.init)
            default: break
            }
            completed.insert(key)
        } catch { if isCurrent() { handle(error,key:key) } }
    }
    func prefetchMoments(near id: String) async {
        let key = timelineFilter.rawValue
        guard tab == .home, canPrefetchMoments, errors[key] == nil,
              timeline.items.suffix(3).contains(where: { $0.id == id }) else { return }
        await load(key,more:true)
    }
    func adjacentMoment(to id: String, step: Int) async -> Moment? {
        if let next = visibleTimeline.neighbor(of:id,step:step) { return next }
        guard step == 1, timeline.items.last?.id == id, canPrefetchMoments else { return nil }
        let scope = timelineFilter, tick = sessionNumber
        await load(scope.rawValue,more:true)
        guard tick == sessionNumber, scope == timelineFilter, tab == .home else { return nil }
        return visibleTimeline.neighbor(of:id,step:step)
    }
    func refreshBanner() async {
        guard !isDemo, user != nil, !loading.contains("banner") else { return }
        let tick = sessionNumber
        loading.insert("banner")
        defer { if tick == sessionNumber { loading.remove("banner") } }
        guard let data = try? await request("system-banner"), tick == sessionNumber,
              let enabled = data["enabled"] as? Bool else { return }
        banner = enabled ? data.text("message").clean : ""
    }
    func openTab(_ target: Tab, force: Bool = false) async {
        guard !isDemo, user != nil else { return }
        switch target {
        case .home:
            // Bootstrap already requests the first feed page. A newly visible
            // home tab should not request it again while the response is pending.
            if timelineFilter == .latest && loading.contains("bootstrap") && !force { return }
            await load(timelineFilter.rawValue,force:force)
            if force { await refreshBanner() }
        case .profile:
            await load("history",force:force); await load("friends"); await loadBadge(force:force)
        case .notifications:
            await refreshBanner(); await load("history"); await load("friends")
            await load("friend-requests",force:true); await load("conversations",force:true)
        case .friends: await load("friends",force:force); await load("friend-requests",force:force)
        case .inbox: await load("conversations",force:force); await load("friends"); await load("friend-requests",force:force)
        case .camera: if draft != nil { await load("friends") }
        }
    }
    func clearGoldProfile() {
        showBadge = false; savedPins = []; profileVisits?.people = []; completed.remove("profile-preferences")
    }
    func setPins(_ values:[String],owner:String) {
        guard owner == user?.id, !owner.isEmpty, isDemo || profileAccess.valid() else { return }
        savedPins = ProfilePins.read(values)
        if !isDemo { UserDefaults.standard.set(savedPins,forKey:"qmst.pins."+owner) }
    }
    func loadBadge(force:Bool = false) async {
        let key = "profile-preferences", tick = sessionNumber
        guard let owner = user?.id, !isDemo, profileAccess.valid(), !loading.contains(key), force || !completed.contains(key) else { return }
        loading.insert(key)
        defer { if sessionNumber == tick { loading.remove(key) } }
        do {
            let raw = try await request(key)
            guard tick == sessionNumber, owner == user?.id, profileAccess.valid() else { return }
            showBadge = raw.text("user_id") == owner && raw.flag("show_gold_badge")
            completed.insert(key)
        } catch { if tick == sessionNumber && (error as? MobileFailure)?.expired == true { handle(error) } }
    }
    func saveBadge(_ visible:Bool) async {
        guard let owner = user?.id, profileAccess.valid(), !writing, !loading.contains("profile-preferences") else { return }
        let tick = sessionNumber
        writing = true
        defer { if tick == sessionNumber { writing = false } }
        do {
            let row = try await request("profile-preferences",body:["show_gold_badge":visible])
            guard row.text("user_id") == owner, (row["show_gold_badge"] as? Bool) == visible else { throw MobileFailure("Chưa xác nhận được thay đổi huy hiệu.") }
            if tick == sessionNumber && profileAccess.valid() { showBadge = visible }
        } catch { if tick == sessionNumber { handle(error) } }
    }
    func protectYesterday() async {
        guard !isDemo, profileAccess.valid(), (shields ?? 0) > 0, !writing else { return }
        let tick = sessionNumber
        writing = true
        defer { if tick == sessionNumber { writing = false } }
        do {
            let row = try await request("streak-shield/restore",body:[:])
            guard tick == sessionNumber else { return }
            guard let left = row.countOrNil("remaining"), !row.text("protectedDay").isEmpty else { throw MobileFailure("Chưa xác nhận được ngày bảo vệ.") }
            shields = left
            notice("Đã bảo vệ chuỗi QMST ngày hôm qua.")
            await restore()
        } catch { if tick == sessionNumber { handle(error) } }
    }
    func loadProfileVisits(force:Bool = false) async {
        let key = "profile-views", tick = sessionNumber
        guard let owner = user?.id, !isDemo, !loading.contains(key), force || profileVisits?.fresh() != true else { return }
        loading.insert(key); errors.removeValue(forKey:key)
        defer { if sessionNumber == tick { loading.remove(key) } }
        do {
            let raw = try await request(key)
            guard tick == sessionNumber, owner == user?.id else { return }
            guard let visits = ProfileVisits(raw,canSeePeople:profileAccess.valid()) else { throw MobileFailure("Chưa đọc được lượt xem hồ sơ.") }
            profileVisits = visits
        } catch { if tick == sessionNumber { handle(error,key:key) } }
    }
    func react(_ moment: Moment) async {
        guard !writing, !hearts.contains(moment.id) else { return }
        writing = true; defer { writing = false }
        do {
            if !isDemo {
                let result = try await request("reaction",body:["reaction":"❤️","momentId":moment.id])
                guard result.flag("reacted"), result.text("momentId") == moment.id else { throw MobileFailure("Chưa thể xác nhận cảm xúc.") }
            }
            hearts.insert(moment.id); UIImpactFeedbackGenerator(style:.soft).impactOccurred()
        } catch { handle(error) }
    }
    func friendAction(_ id: String, action: String) async throws {
        guard !writing else { throw MobileFailure("Đợi thao tác trước hoàn tất nhé.") }
        writing = true; defer { writing = false }
        let result = try await request("friend-action",body:["userId":id,"action":action])
        guard result.flag("updated"), result.text("userId") == id else { throw MobileFailure("Chưa xác nhận được thay đổi.") }
        if action == "accept" { requests.removeAll { $0.id == id }; await load("friends",force:true) }
    }
    func openChat(_ person: Person, id: String? = nil, reply: Moment? = nil) {
        let existing = conversations.first { $0.peer == person.id }?.id
        chat = ChatRoute(peer:person,conversationId:id ?? existing,reply:reply)
    }
    func sendVideo(_ video:VideoUpload, caption:String, recipients:Set<String>, progress:(String) -> Void) async throws {
        guard !isDemo, !writing, !signingOut, user != nil, !recipients.isEmpty,
              recipients.isSubset(of:Set(friends.map(\.id))) else { throw MobileFailure("Chọn người nhận trong danh sách bạn bè.") }
        let tick = sessionNumber
        writing = true
        defer { if tick == sessionNumber { writing = false } }
        try await api.publishVideo(video,caption:caption,recipients:recipients.sorted(),progress:progress)
        guard tick == sessionNumber else { throw CancellationError() }
        tab = .home; notice("Đã gửi video!")
        await refreshPublishedMoments()
    }
    private func refreshPublishedMoments() async {
        // Publishing invalidates both first pages and their continuations.
        historyRevision += 1
        loading.remove("history")
        loading.remove("feed")
        history = PageData()
        if timelineFilter == .mine { historyRequestedDuringBootstrap = true }
        await restore()
    }
    func sendPhoto() async throws {
        guard let picture = draft, !writing else { throw MobileFailure("Chọn ảnh trước nhé.") }
        guard !draftPeople.isEmpty, draftPeople.isSubset(of:Set(friends.map(\.id))) else { throw MobileFailure("Chọn ít nhất một người bạn.") }
        guard draftCaption.unicodeScalars.count <= 200 else { throw MobileFailure("Chú thích tối đa 200 ký tự.") }
        if !isDemo && usedFrame && !mayFrame {throw MobileFailure("Quyền dùng khung đã thay đổi. Kiểm tra lại trước khi gửi.")}
        if !isDemo && !mayStyle && draftPreset?.basic == false {throw MobileFailure("Chọn lại caption phù hợp với tài khoản.")}
        let style = draftDate == nil && mayStyle ? draftPreset?.style(draftCaption):nil
        let output = style == nil ? FrameComposer.flatten(picture,preset:draftPreset,caption:draftCaption):picture
        writing = true; defer { writing = false }
        if isDemo {
            let uuid = UUID().uuidString
            let post = Moment(["id":uuid,"userId":"me","userName":"Bạn","caption":draftCaption,"createdAt":ISO8601DateFormatter().string(from: Date())])
            faces[uuid] = output; feed.items.insert(post,at:0); history.items.insert(post,at:0)
            if faces.count > 8, let last = history.items.last(where:{faces[$0.id] != nil}) { faces[last.id] = nil; feed.items.removeAll{$0.id == last.id}; history.items.removeAll{$0.id == last.id} }
            savedPins = savedPins.filter { pin in history.items.contains { $0.id == pin } }
            clearDraft(); tab = .home; notice("Đã thêm vào bản thử trên máy."); return
        }
        let image = try await Task.detached(priority: .userInitiated) { try ExportPhoto.jpeg(output) }.value
        let recipients = Array(draftPeople)
        if let date = draftDate {
            guard date > Date(), date.timeIntervalSinceNow <= 604800 else { throw MobileFailure("Chọn một thời điểm trong 7 ngày tới.") }
            let result = try await request("scheduled-posts",body:["requestId":scheduleId,"images":[["image":image,"caption":draftCaption]],"recipients":recipients,"startAt":ISO8601DateFormatter().string(from: date),"intervalMinutes":5])
            guard !result.rows("jobs").isEmpty else { throw MobileFailure("Chưa xác nhận lịch. Kiểm tra lịch trước khi thử lại.") }
            clearDraft(); tab = .home; notice("Đã hẹn giờ đăng ảnh.")
        } else {
            var payload:Object = ["image":image,"caption":draftCaption,"recipients":recipients]
            if let style=style {payload["captionStyle"]=style}
            let result = try await request("locket/post-moment",body:payload)
            guard result.flag("published"), !result.text("id").isEmpty else { throw MobileFailure("Chưa có xác nhận. Kiểm tra trước khi đăng lại nhé.") }
            clearDraft(); tab = .home; notice(result.text("sessionWarning").nonempty ?? "Đã gửi khoảnh khắc!")
            await refreshPublishedMoments()
        }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }
}
struct ChatRoute: Identifiable {
    let id = UUID(); let peer: Person; var conversationId: String?; var reply: Moment?
}

#if DEBUG && targetEnvironment(simulator)
extension MobileStore {
    func simulatorChecks() async {
        let sample = UIImage(named:"afterglow")!
        let hill = UIImage(named:"highland")!
        let storyPhotos = [sample,hill,sample,hill]
        for theme in StoryTheme.allCases {
            for count in 1...4 {
                autoreleasepool {
                    let image = StoryRenderer.render(images:Array(storyPhotos.prefix(count)),title:count == 1 ? "" : "Từ rừng đến biển 🌙",theme:theme)
                    precondition(image.cgImage?.width == 1080 && image.cgImage?.height == 1920)
                }
            }
        }
        let editor = PhotoEditor()
        let presets = CameraAssets.captions
        precondition(presets.count == 401 && presets.filter(\.basic).count == 128)
        let library = CameraAssets.frames
        let forward = await adjacentMoment(to:"sun",step:1)
        let back = await adjacentMoment(to:"walk",step:-1)
        precondition(forward?.userId == "minh" && back?.userId == "an")
        momentSearch = MomentSearch(expanded:true,grid:true,query:"bien",period:.week)
        let filteredNext = await adjacentMoment(to:"sun",step:1)
        let filteredEnd = await adjacentMoment(to:"sea",step:1)
        precondition(visibleTimeline.items.map(\.id) == ["sun","sea"] && filteredNext?.id == "sea" && filteredEnd == nil)
        precondition(feed.items.count == 5 && !momentSearch.allowsPrefetch)
        momentSearch = MomentSearch()
        let favoriteKey = "qmst-test-" + UUID().uuidString
        let target = library.first { $0.booth }!
        let saved = FrameFavorites.toggle(target,key:favoriteKey)
        precondition(FrameFavorites.load(favoriteKey) == saved && saved == Set([target.id]))
        let removed = FrameFavorites.toggle(target,key:favoriteKey)
        precondition(removed.isEmpty)
        UserDefaults.standard.removeObject(forKey:favoriteKey)
        precondition(library.filter(\.booth).map { $0.slots.count }.sorted() == [2,3,4,5,6])
        for frame in library where frame.booth {
            let art = try! await frameImage(frame,small:false)
            editor.startBooth(LoadedFrame(item:frame,image:art))
            precondition(editor.boothPreview?.size.width == 300 && editor.requiredPhotos == frame.slots.count)
            for idx in frame.slots.indices {
                let result = editor.accept(idx.isMultiple(of:2) ? sample:hill)
                precondition((result != nil) == (idx+1 == frame.slots.count))
            }
            precondition(editor.completedBooth && editor.export()?.size.width == 1080)
            editor.undoPhoto()
            precondition(!editor.completedBooth && editor.frames.count == frame.slots.count-1 && editor.original == nil)
            let retake = editor.accept(hill)
            precondition(retake != nil && editor.completedBooth)
        }
        let border = library.first { !$0.booth }!
        editor.selectedFrame = LoadedFrame(item:border,image:try! await frameImage(border,small:false))
        let output = FrameComposer.flatten(editor.export()!,preset:presets.first,caption:"Hẹn nhau")
        precondition(output.size.width == 1080 && editor.usesFrame)
        editor.startBooth(nil)
        precondition(!editor.usesFrame && editor.frames.isEmpty)
        for _ in 0..<3 { let partial = editor.accept(sample); precondition(partial == nil) }
        let photo = editor.accept(sample)!
        precondition(photo.size == CGSize(width:1080,height:1080) && editor.completedBooth)
        editor.transform(mirror:true); editor.zoom = 2; editor.offset = CGSize(width:0.1,height:0.1)
        draft = editor.export(); draftCaption = "Bản thử"
        do {
            let recap = try await RecapVideo.make(images:[sample,hill],title:"Kỷ niệm",theme:.sun)
            let bytesWritten = try recap.resourceValues(forKeys:[.fileSizeKey]).fileSize
            precondition((bytesWritten ?? 0) > 0)
            try FileManager.default.removeItem(at:recap)
            let encoded = try ExportPhoto.jpeg(draft!)
            let data = Data(base64Encoded:String(encoded.dropFirst("data:image/jpeg;base64,".count)))!
            precondition(data.count < 300000 && UIImage(data:data) != nil)
            let small = try ExportPhoto.avatar(photo)
            let bytes = Data(base64Encoded:String(small.dropFirst("data:image/jpeg;base64,".count)))!
            precondition(bytes.count < 150000 && UIImage(data:bytes)?.size.width == 512)
            var page = PageData()
            try page.apply(["moments":[["id":"a","userId":"other"],["id":"a","userId":"me"],["id":"b","userId":"other"]],"cursor":"2","hasMore":true], authorID:"me")
            precondition(page.items.count == 1 && page.items.first?.userId == "me" && page.cursor == "2")
            try page.apply(["moments":[["id":"a","userId":"me"],["id":"c","userId":"me"]],"cursor":"2","hasMore":true], more:true, authorID:"me")
            precondition(page.items.count == 2 && page.cursor == nil)
            precondition(TimelineFilter.mine.query(owner:"me",cursor:"next")["userId"] == "me")
            do {try await sendPhoto();preconditionFailure("An empty selection should be rejected")} catch {precondition(draft != nil)}
            draftPeople = ["an"];try await sendPhoto()
            precondition(draft == nil && history.items.first?.caption == "Bản thử" && feed.items.first?.id == history.items.first?.id)
            let album = ProfileAlbum(history.items,owner:"me")
            precondition(shields == 2 && profileVisits?.people.first?.id == "an" && savedPins == ["hill"])
            precondition(album.visible(.pinned,pins:savedPins,day:nil).first?.id == "hill")
            setPins(["camp","camp","sea"],owner:"me"); precondition(savedPins == ["camp","sea"])
            setPins([],owner:"other"); precondition(savedPins.count == 2)
            precondition(!album.visible(.date,pins:savedPins,day:album.days.first).isEmpty)
            let friend = feed.items.first(where:{$0.userId == "an"})!
            await react(friend);await react(friend);precondition(hearts.count == 1)
            momentSearch = MomentSearch(expanded:true,grid:true,query:"private")
            await signOut();precondition(user == nil && faces.isEmpty && hearts.isEmpty && !isDemo && history.items.isEmpty && demoMessages.isEmpty && savedPins.isEmpty && profileVisits == nil)
            precondition(momentSearch.allowsPrefetch && momentSearch.query.isEmpty)
            try "Friend swipe, favorite save and removal, Recap MP4, 401 caption presets (128 basic), 2–6 cell PTB, retakes, frame overlays, Story (12 layouts), photo export, profile pins, date filters, visits, profile pagination, recipients, demo publish, reaction and logout passed.".write(to:FileManager.default.temporaryDirectory.appendingPathComponent("qmst-results.txt"),atomically:true,encoding:.utf8)
        } catch {preconditionFailure("Local simulator check failed: " + error.localizedDescription)}
    }
}
#endif
