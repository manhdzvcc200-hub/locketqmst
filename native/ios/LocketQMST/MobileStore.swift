import SwiftUI
import UIKit

@MainActor final class MobileStore: ObservableObject {
    enum Tab: Int, CaseIterable {
        case home, friends, camera, inbox, profile
        var title: String { ["Trang chủ", "Bạn bè", "Camera", "Hộp thư", "Cá nhân"][rawValue] }
        var symbol: String { ["house", "person.2", "camera", "bubble.left.and.bubble.right", "person.crop.circle"][rawValue] }
    }
    @Published var tab: Tab = .home
    @Published var user: Person?
    @Published var isDemo = false
    @Published var launching = true
    @Published var signingIn = false
    @Published var signingOut = false
    @Published var loginMessage = ""
    @Published var showLogin = false
    @Published var toast: String?
    @Published var feed = PageData()
    @Published var history = PageData()
    @Published var streak = 0
    @Published var gold = false
    @Published var banner = ""
    @Published var friends = [Person]()
    @Published var requests = [Person]()
    @Published var conversations = [ContactThread]()
    @Published var hearts = Set<String>()
    @Published var loading = Set<String>()
    @Published var errors = [String:String]()
    @Published var completed = Set<String>()
    @Published var draft: UIImage?
    @Published var draftCaption = ""
    @Published var draftPeople = Set<String>()
    @Published var draftDate: Date?
    @Published var faces = [String: UIImage]()
    @Published var studio: StudioRoute?
    @Published var preview: Moment?
    @Published var chat: ChatRoute?
    @Published var writing = false
    @Published var sessionNumber = 0
    @Published var returnedFromStudio = false
    private let api = MobileAPI()
    private var didStart = false
    private var toastTask: Task<Void,Never>?
    private var scheduleId = UUID().uuidString
    var unread: Int { requests.count + conversations.reduce(0) { $0 + $1.unread } }
    func person(_ id: String, fallback: Person? = nil) -> Person {
        if let me = user, id == me.id { return me }
        return friends.first { $0.id == id } ?? fallback ?? Person(["id":id])
    }
    func notice(_ message: String) {
        toastTask?.cancel(); toast = message
        toastTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_500_000_000)
            if !Task.isCancelled { self?.toast = nil }
        }
    }
    func clearDraft() {
        draft = nil; draftCaption = ""; draftPeople = []; draftDate = nil; scheduleId = UUID().uuidString
    }
    private func reset() {
        sessionNumber += 1; api.invalidate(); user = nil; isDemo = false; tab = .home
        feed = PageData(); history = PageData(); streak = 0; gold = false; banner = ""
        friends = []; requests = []; conversations = []; hearts = []; errors = [:]; completed = []; loading = []
        clearDraft(); faces = [:]; studio = nil; chat = nil; preview = nil; writing = false
        toastTask?.cancel(); toast = nil; showLogin = false; loginMessage = ""; returnedFromStudio = false
    }
    func start() async {
        guard !didStart else { return }; didStart = true
        #if DEBUG && targetEnvironment(simulator)
        if let value = ProcessInfo.processInfo.environment["QMST_SCREEN"] {
            if value == "login" { launching = false; showLogin = true; return }
            if let index = Int(value), let screen = Tab(rawValue:index) { demo(); tab = screen; return }
        }
        #endif
        guard await api.hasSession() else { launching = false; return }
        await restore()
    }
    func restore() async {
        guard !isDemo, !loading.contains("bootstrap") else { return }
        let tick = sessionNumber
        loading.insert("bootstrap")
        defer { loading.remove("bootstrap"); launching = false }
        do {
            let raw = try await api.request("bootstrap")
            guard sessionNumber == tick else { return }
            if raw.flag("authenticated") {
                let profile = Person(raw.object("user"))
                guard !profile.id.isEmpty else { throw MobileFailure("Chưa đọc được hồ sơ.") }
                if let old = user, old.id != profile.id {
                    reset(); launching = true; didStart = false
                    Task { await self.start() }; return
                }
                user = profile; gold = raw.text("membershipTier") == "gold"; streak = raw.object("streak").int("currentCount")
                let announcement = raw.object("system").object("banner")
                banner = announcement.flag("enabled") ? announcement.text("message") : ""
                for endpoint in ["feed", "history"] {
                    if raw[endpoint] is Object {
                        if endpoint == "feed" { try? feed.apply(raw.object(endpoint)) } else { try? history.apply(raw.object(endpoint)) }
                        errors.removeValue(forKey:endpoint)
                    }
                }
                showLogin = false; loginMessage = ""
                if !feed.loaded { await load("feed") }
            } else if user != nil { reset(); loginMessage = "Phiên đăng nhập đã kết thúc." }
            else { loginMessage = "" }
        } catch {
            if sessionNumber != tick { return }
            if user == nil { loginMessage = error.localizedDescription } else { handle(error) }
        }
    }
    func signIn(_ identifier: String, password: String) async {
        guard !signingIn, user == nil else { return }
        guard !identifier.clean.isEmpty && !password.isEmpty else { loginMessage = "Nhập tài khoản và mật khẩu để tiếp tục."; return }
        signingIn = true; loginMessage = ""; defer { signingIn = false }
        do {
            let current = try await api.request("session")
            if !current.flag("authenticated") {
                let result = try await api.request("login", body:["identifier":identifier.clean, "password":password])
                guard result.flag("authenticated"), !result.object("user").text("id").isEmpty else { throw MobileFailure("Đăng nhập chưa được xác nhận.") }
                user = Person(result.object("user")); gold = result.text("membershipTier") == "gold"; showLogin = false
            }
            await restore()
        } catch { loginMessage = error.localizedDescription }
    }
    func signOut() async {
        guard !writing, !signingOut else { return }
        if isDemo { reset(); return }
        signingOut = true; api.invalidate()
        var local = false
        do {
            let session = try await api.request("session")
            if session.flag("authenticated") { _ = try await api.request("logout",body:[:]) }
        } catch { local = true }
        await api.clear(); reset(); signingOut = false
        if local { loginMessage = "Đã gỡ tài khoản khỏi máy. Chưa xác nhận đăng xuất trên máy chủ." }
    }
    func demo() {
        guard !signingIn, !signingOut else { return }
        reset(); isDemo = true; launching = false
        user = Person(["id":"me","name":"Bạn","username":"ban"])
        friends = [Person(["id":"an","name":"An Nhiên","username":"nhien.an"]), Person(["id":"minh","name":"Minh Anh","username":"minhanh"])]
        let iso = ISO8601DateFormatter()
        let a = Moment(["id":"sun", "userId":"an", "userName":"An Nhiên", "caption":"Mặt trời xuống biển rồi, còn cậu?", "createdAt":iso.string(from:Date().addingTimeInterval(-612))],art:"afterglow")
        let b = Moment(["id":"hill", "userId":"me", "userName":"Bạn", "caption":"Sáng nay ở trên đồi", "createdAt":iso.string(from:Date().addingTimeInterval(-9400))],art:"highland")
        feed = PageData(items:[a,b],loaded:true); history = PageData(items:[b],loaded:true)
        conversations = [ContactThread(["id":"demo", "peerId":"an", "lastMessage":"Hôm nay trời đẹp ghê!", "updatedAt":a.date])]
        completed = ["friends", "friend-requests", "conversations"]; streak = 3
    }
    func handle(_ error: Error, key: String? = nil) {
        if error is CancellationError { return }
        if (error as? MobileFailure)?.expired == true {
            reset(); loginMessage = error.localizedDescription; return
        }
        if let key = key { errors[key] = error.localizedDescription } else { notice(error.localizedDescription) }
    }
    func request(_ endpoint: String, query: [String:String] = [:], body: Object? = nil) async throws -> Object {
        guard !isDemo, user != nil, !signingOut else { throw MobileFailure("Đăng nhập để dùng tính năng này.") }
        return try await api.request(endpoint,query:query,body:body)
    }
    func load(_ key: String, force: Bool = false, more: Bool = false) async {
        guard user != nil, !isDemo, !signingOut, !loading.contains(key) else { return }
        let data = key == "feed" ? feed : history
        let page = key == "feed" || key == "history"
        if !force && !more && (page ? data.loaded : completed.contains(key)) { return }
        if more && data.cursor == nil { return }
        let tick = sessionNumber
        loading.insert(key); errors.removeValue(forKey:key)
        defer { if tick == sessionNumber { loading.remove(key) } }
        do {
            var params: [String:String] = page ? ["limit":key == "feed" ? "18":"30"] : [:]
            if more { params["cursor"] = data.cursor }
            let raw = try await request(key,query:params)
            guard tick == sessionNumber else { return }
            switch key {
            case "feed": try feed.apply(raw,more:more)
            case "history": try history.apply(raw,more:more)
            case "friends": friends = raw.rows("friends").map(Person.init).filter { !$0.id.isEmpty }
            case "friend-requests": requests = raw.rows("incoming").map(Person.init).filter { !$0.id.isEmpty }
            case "conversations": conversations = raw.rows("conversations").map(ContactThread.init)
            default: break
            }
            completed.insert(key)
        } catch { if tick == sessionNumber { handle(error,key:key) } }
    }
    func openTab(_ target: Tab, force: Bool = false) async {
        guard !isDemo, user != nil else { return }
        switch target {
        case .home: await load("feed",force:force)
        case .profile: await load("history",force:force)
        case .friends: await load("friends",force:force); await load("friend-requests",force:force)
        case .inbox: await load("conversations",force:force); await load("friends"); await load("friend-requests",force:force)
        case .camera: if draft != nil { await load("friends") }
        }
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
    func sendPhoto() async throws {
        guard let picture = draft, !writing else { throw MobileFailure("Chọn ảnh trước nhé.") }
        guard !draftPeople.isEmpty, draftPeople.isSubset(of:Set(friends.map(\.id))) else { throw MobileFailure("Chọn ít nhất một người bạn.") }
        guard draftCaption.unicodeScalars.count <= 200 else { throw MobileFailure("Chú thích tối đa 200 ký tự.") }
        writing = true; defer { writing = false }
        if isDemo {
            let uuid = UUID().uuidString
            let post = Moment(["id":uuid,"userId":"me","userName":"Bạn","caption":draftCaption,"createdAt":ISO8601DateFormatter().string(from: Date())])
            faces[uuid] = picture; feed.items.insert(post,at:0); history.items.insert(post,at:0)
            if faces.count > 8, let last = history.items.last(where:{faces[$0.id] != nil}) { faces[last.id] = nil; feed.items.removeAll{$0.id == last.id}; history.items.removeAll{$0.id == last.id} }
            clearDraft(); tab = .home; notice("Đã thêm vào bản thử trên máy."); return
        }
        let image = try await Task.detached(priority: .userInitiated) { try ExportPhoto.jpeg(picture) }.value
        let recipients = Array(draftPeople)
        if let date = draftDate {
            guard date > Date(), date.timeIntervalSinceNow <= 604800 else { throw MobileFailure("Chọn một thời điểm trong 7 ngày tới.") }
            let result = try await request("scheduled-posts",body:["requestId":scheduleId,"images":[["image":image,"caption":draftCaption]],"recipients":recipients,"startAt":ISO8601DateFormatter().string(from: date),"intervalMinutes":5])
            guard !result.rows("jobs").isEmpty else { throw MobileFailure("Chưa xác nhận lịch. Kiểm tra lịch trước khi thử lại.") }
            clearDraft(); tab = .home; notice("Đã hẹn giờ đăng ảnh.")
        } else {
            let result = try await request("locket/post-moment",body:["image":image,"caption":draftCaption,"recipients":recipients])
            guard result.flag("published"), !result.text("id").isEmpty else { throw MobileFailure("Chưa có xác nhận. Kiểm tra trước khi đăng lại nhé.") }
            clearDraft(); tab = .home; notice(result.text("sessionWarning").nonempty ?? "Đã gửi khoảnh khắc!")
            history.loaded = false; await restore()
        }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }
}
struct StudioRoute: Identifiable { let id: String }
struct ChatRoute: Identifiable {
    let id = UUID(); let peer: Person; var conversationId: String?; var reply: Moment?
}
