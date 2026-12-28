import Foundation
import WebKit
import Security

// All first-party reads and writes use the same HTTPS origin as the existing app.
// The app stores no password and never persists an API response.
typealias Object = [String: Any]
extension Dictionary where Key == String, Value == Any {
    func text(_ key: String) -> String { self[key] as? String ?? "" }
    func flag(_ key: String) -> Bool { self[key] as? Bool == true }
    func int(_ key: String) -> Int { (self[key] as? NSNumber)?.intValue ?? 0 }
    func object(_ key: String) -> Object { self[key] as? Object ?? [:] }
    func rows(_ key: String) -> [Object] { self[key] as? [Object] ?? [] }
}

struct MobileFailure: LocalizedError {
    let message: String
    var expired = false
    var errorDescription: String? { message }
    init(_ message: String, expired: Bool = false) { self.message = message; self.expired = expired }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

struct VideoUpload {
    let movie: URL
    let cover: URL
    let duration: Double

    func metadata(caption: String, recipients: [String]) throws -> Object {
        func size(_ file:URL) throws -> Int? {
            let attributes = try FileManager.default.attributesOfItem(atPath:file.path)
            return (attributes[.size] as? NSNumber)?.intValue
        }
        guard movie.isFileURL, cover.isFileURL, movie != cover, duration.isFinite, duration > 0, duration <= 30,
              let movieBytes = try size(movie), movieBytes > 0,
              let coverBytes = try size(cover), (1...300_000).contains(coverBytes) else {
            throw MobileFailure("Video hoặc ảnh xem trước chưa hợp lệ.")
        }
        guard caption.unicodeScalars.count <= 200, (1...100).contains(recipients.count),
              Set(recipients).count == recipients.count,
              recipients.allSatisfy({ $0.range(of:#"\A[A-Za-z0-9_-]{1,128}\z"#,options:.regularExpression) != nil }) else {
            throw MobileFailure("Chọn từ 1 đến 100 người nhận và viết tối đa 200 ký tự.")
        }
        return ["videoBytes":movieBytes,"thumbnailBytes":coverBytes,"duration":duration,"caption":caption,"recipients":recipients]
    }

    static func destination(_ raw: String) -> URL? {
        guard raw.range(of:##"\Ahttps://(?:firebasestorage|storage)\.googleapis\.com(?::443)?/[^\s\\#]+\z"##,options:.regularExpression) != nil,
              let url = URL(string:raw), url.user == nil, url.password == nil, url.fragment == nil,
              url.host == "firebasestorage.googleapis.com" || url.host == "storage.googleapis.com" else { return nil }
        return url
    }
    static func requests(_ raw: Object) throws -> (id:String, cover:URLRequest, movie:URLRequest) {
        let id = raw.text("assetId")
        guard id.range(of:#"\A[a-f0-9]{20}\z"#,options:.regularExpression) != nil,
              let video = destination(raw.text("videoUploadUrl")), let thumbnail = destination(raw.text("thumbnailUploadUrl")),
              video != thumbnail else { throw MobileFailure("Locket chưa cấp địa chỉ tải video hợp lệ.") }
        func upload(_ url: URL) -> URLRequest {
            var request = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:90)
            request.httpMethod = "POST"
            request.httpShouldHandleCookies = false
            request.setValue("application/octet-stream",forHTTPHeaderField:"Content-Type")
            request.setValue("resumable",forHTTPHeaderField:"X-Goog-Upload-Protocol")
            request.setValue("upload, finalize",forHTTPHeaderField:"X-Goog-Upload-Command")
            request.setValue("0",forHTTPHeaderField:"X-Goog-Upload-Offset")
            return request
        }
        return (id,upload(thumbnail),upload(video))
    }
}

extension URLComponents {
    mutating func setAPIQuery(_ query: [String: String]) {
        guard !query.isEmpty else { return }
        queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
        // URLSearchParams on the server reads a literal plus as a space.
        // Escape it after Foundation encodes the other query characters.
        percentEncodedQuery = percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
    }
}

// Only the server-issued first-party cookie and absolute expiry are durable.
// Guest login challenges, profile data and CSRF tokens stay in memory.
struct SessionCookie: Codable, Equatable {
    let value: String
    let expires: Date
    var header: String { "luma_session=" + value }
    var valid: Bool { value.range(of: #"\A[a-f0-9]{64}\z"#, options: .regularExpression) != nil }

    static func parse(_ header: String, now: Date) -> SessionCookie? {
        let fields = header.components(separatedBy: ";").map { $0.clean }
        guard fields.first?.hasPrefix("luma_session=") == true else { return nil }
        let attributes = fields.dropFirst().map { $0.lowercased() }
        let keys = attributes.map { $0.components(separatedBy:"=")[0].clean }
        guard Set(keys).count == keys.count, !keys.contains("domain"),
              ["path=/", "secure", "httponly", "samesite=strict"].allSatisfy(attributes.contains),
              let field = attributes.first(where: { $0.hasPrefix("max-age=") }),
              let seconds = Int(field.dropFirst("max-age=".count)), seconds > 0 else { return nil }
        let cookie = SessionCookie(value: String(fields[0].dropFirst("luma_session=".count)),
                                   expires: now.addingTimeInterval(TimeInterval(min(seconds, 2_592_000))))
        return cookie.valid ? cookie : nil
    }
}

@MainActor protocol SessionVault {
    func load() async throws -> SessionCookie?
    func save(_ cookie: SessionCookie) throws
    func clear()
}

@MainActor private final class KeychainSessionVault: SessionVault {
    // Use the signing identity's default access group. Do not hard-code the
    // development team's identifier when the IPA will be signed for installation.
    private let item: [String:Any] = [kSecClass as String:kSecClassGenericPassword,
        kSecAttrService as String:MobileAPI.origin, kSecAttrAccount as String:"luma_session.v1",
        kSecAttrSynchronizable as String:false]
    private let flag = "qmst.hasKeychainSession.v1"
    private var legacy: HTTPCookie?

    func load() async throws -> SessionCookie? {
        // An absent flag identifies a pre-Keychain installation (or a clean install).
        // A false flag also prevents resurrecting an old cookie after offline logout.
        guard let enabled = UserDefaults.standard.object(forKey:flag) as? Bool else {
            let store = WKWebsiteDataStore.default().httpCookieStore
            let cookies: [HTTPCookie] = await withCheckedContinuation { done in
                store.getAllCookies { done.resume(returning:$0) }
            }
            guard UserDefaults.standard.object(forKey:flag) == nil else { return nil }
            legacy = cookies.first { $0.name == "luma_session" && $0.domain == URL(string:MobileAPI.origin)?.host &&
                $0.path == "/" && $0.isSecure && $0.isHTTPOnly }
            guard let old = legacy else { clear(); return nil }
            // The server must validate this candidate before we save it.
            return SessionCookie(value:old.value, expires:old.expiresDate ?? .distantFuture)
        }
        guard enabled else { return nil }
        var query = item
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var data: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &data)
        if status == errSecItemNotFound { clear(); return nil }
        guard status == errSecSuccess else { throw MobileFailure("Chưa đọc được phiên đã lưu. Mở khóa thiết bị rồi thử lại.") }
        guard let bytes = data as? Data, let cookie = try? JSONDecoder().decode(SessionCookie.self, from:bytes) else {
            clear(); return nil
        }
        return cookie
    }
    func save(_ cookie: SessionCookie) throws {
        let attributes: [String:Any] = [kSecValueData as String:try JSONEncoder().encode(cookie),
            kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(item as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(item.merging(attributes) { _, new in new } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw MobileFailure("Chưa lưu được phiên vào Chuỗi khóa trên thiết bị.") }
        UserDefaults.standard.set(true, forKey:flag)
        removeLegacy()
    }
    func clear() {
        UserDefaults.standard.set(false, forKey:flag)
        SecItemDelete(item as CFDictionary)
        removeLegacy()
    }
    private func removeLegacy() {
        if let cookie = legacy {
            WKWebsiteDataStore.default().httpCookieStore.delete(cookie, completionHandler:nil)
            legacy = nil
        }
    }
}

@MainActor final class MobileAPI {
    static let origin = "https://locketqmst.vercel.app"
    private static let home = URL(string: origin + "/")!
    private struct Access {
        var cookie: SessionCookie
        var csrf = ""
        var owner: String?
        var authenticated = true
    }
    private var active: Access?
    private var epoch = 0
    private let vault: SessionVault
    typealias Transport = @MainActor (URLRequest) async throws -> (Data, URLResponse)
    private let transport: Transport
    private let now: () -> Date
    private(set) var persistenceFailed = false
    var onExpired: (@MainActor (String) -> Void)?

    init(vault: SessionVault? = nil, now: @escaping () -> Date = Date.init, transport: Transport? = nil) {
        self.vault = vault ?? KeychainSessionVault()
        self.now = now
        if let transport = transport { self.transport = transport; return }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.timeoutIntervalForRequest = 22
        configuration.timeoutIntervalForResource = 50
        let session = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
        self.transport = { try await session.data(for:$0) }
    }
    private func check(_ expected: Int) throws {
        guard !Task.isCancelled, epoch == expected else { throw CancellationError() }
    }
    func resumeSession() async throws -> Object? {
        let expected = epoch
        if active == nil {
            let candidate = try await vault.load()
            try check(expected)
            guard let cookie = candidate else { return nil }
            guard cookie.valid, cookie.expires > now() else { vault.clear(); return nil }
            active = Access(cookie:cookie)
        }
        return try await request("session")
    }
    func invalidate() { epoch += 1; active = nil; persistenceFailed = false }
    private func expire(_ message: String = "Phiên đã hết hạn. Vui lòng đăng nhập lại.") throws -> Never {
        invalidate(); vault.clear(); onExpired?(message)
        throw MobileFailure(message, expired:true)
    }
    private func persist(_ cookie: SessionCookie) {
        do { try vault.save(cookie); persistenceFailed = false }
        catch { persistenceFailed = true } // Continue in memory, never fall back to plaintext.
    }
    func publishVideo(_ video: VideoUpload, caption: String, recipients: [String], progress: (String) -> Void) async throws {
        let expected = epoch
        var metadata = try video.metadata(caption:caption,recipients:recipients)
        progress("Đang chuẩn bị gửi…")
        let start = try await request("video/start",body:metadata)
        let targets = try VideoUpload.requests(start)
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil; config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil; config.urlCache = nil; config.timeoutIntervalForResource = 300
        let transfer = URLSession(configuration:config,delegate:NoRedirects(),delegateQueue:nil)
        defer { transfer.invalidateAndCancel() }
        for (destination, file, label) in [(targets.cover,video.cover,"ảnh xem trước"),(targets.movie,video.movie,"video")] {
            guard !Task.isCancelled, expected == epoch else { throw CancellationError() }
            progress("Đang tải \(label) lên…")
            let response: URLResponse
            do { (_,response) = try await transfer.upload(for:destination,fromFile:file) }
            catch { throw MobileFailure("Chưa tải được \(label). Kiểm tra kết nối rồi thử lại.") }
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode), http.url == destination.url,
                  (http.value(forHTTPHeaderField:"X-Goog-Upload-Status") ?? "final") == "final" else {
                throw MobileFailure("Locket chưa xác nhận tải xong \(label).")
            }
        }
        guard !Task.isCancelled, expected == epoch else { throw CancellationError() }
        progress("Đang chờ Locket xác nhận…")
        metadata["assetId"] = targets.id
        let result = try await request("video/publish",body:metadata)
        guard result.flag("published"), !result.text("id").clean.isEmpty else {
            throw MobileFailure("Chưa xác nhận được video đã đăng. Kiểm tra Locket trước khi gửi lại.")
        }
    }
    // Detach first. The optional server call only sees the discarded credential
    // and has no path to install its response, even if another account logs in.
    func clear() -> @MainActor () async -> Bool {
        let previous = active
        invalidate(); vault.clear()
        return { [self] in
            guard var old = previous, old.authenticated, old.cookie.expires > now() else { return true }
            do {
                if old.csrf.isEmpty {
                    let (response, raw) = try await exchange("session", access:old)
                    guard response.statusCode == 200, let signedIn = raw["authenticated"] as? Bool else { return false }
                    if !signedIn { return true }
                    old.csrf = raw.text("csrfToken")
                }
                let (response, raw) = try await exchange("logout", body:[:], access:old)
                return response.statusCode == 200 && raw["authenticated"] as? Bool == false
            } catch { return false }
        }
    }
    // Only private PTB assets require the first-party cookie. Neither catalog
    // accepts arbitrary URLs, redirects or third-party hosts.
    func frameData(_ path:String,booth:Bool) async throws -> Data {
        let expected = epoch
        let root = booth ? "/api/photobooth-library/image/":"/assets/"
        guard path.hasPrefix(root), !path.contains(".."), !path.contains("%"),
              let url = URL(string:Self.origin+path), url.host == Self.home.host, url.query == nil, url.fragment == nil else { throw MobileFailure("Đường dẫn khung chưa hợp lệ.") }
        var req = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData)
        req.httpShouldHandleCookies = false
        if booth {
            guard let current = active, current.owner != nil else { throw CancellationError() }
            guard current.cookie.expires > now() else { try expire() }
            req.setValue(current.cookie.header,forHTTPHeaderField:"Cookie")
        }
        let (data,response) = try await transport(req)
        try Task.checkCancellation()
        guard expected == epoch else {throw CancellationError()}
        if booth, let http = response as? HTTPURLResponse, http.url == url, http.statusCode == 401 {
            _ = try await request("session")
        }
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url == url,
              http.mimeType?.hasPrefix("image/") == true, data.count <= 5*1024*1024 else {throw MobileFailure("Chưa tải được khung này.")}
        return data
    }
    private func exchange(_ endpoint: String, query: [String: String] = [:], body: Object? = nil,
                          access: Access?) async throws -> (HTTPURLResponse, Object) {
        guard endpoint.range(of:#"\A[a-z-]+(?:/[a-zA-Z0-9_-]+)*\z"#, options:.regularExpression) != nil,
              var parts = URLComponents(string: Self.origin + "/api/" + endpoint) else { throw MobileFailure("Đường dẫn không hợp lệ.") }
        parts.setAPIQuery(query)
        guard let url = parts.url, url.host == Self.home.host else { throw MobileFailure("Đường dẫn không hợp lệ.") }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        req.httpShouldHandleCookies = false
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue(access?.cookie.header, forHTTPHeaderField:"Cookie")
        if let body = body {
            guard let csrf = access?.csrf, !csrf.isEmpty else { throw MobileFailure("Chưa xác nhận được phiên. Hãy thử lại.") }
            req.httpMethod = "POST"
            req.setValue(Self.origin, forHTTPHeaderField: "Origin")
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue(csrf, forHTTPHeaderField: "X-CSRF-Token")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let data: Data, response: URLResponse
        do { (data, response) = try await transport(req) }
        catch {
            if Task.isCancelled { throw CancellationError() }
            let uncertain = body != nil && !["login", "logout"].contains(endpoint)
            throw MobileFailure(uncertain ? "Chưa có xác nhận từ máy chủ. Kiểm tra trước khi gửi lại nhé." : "Không kết nối được. Kiểm tra mạng rồi thử lại nhé.")
        }
        guard let http = response as? HTTPURLResponse, http.url == url, data.count <= 8 * 1024 * 1024,
              let result = try? JSONSerialization.jsonObject(with: data) as? Object else {
            throw MobileFailure("Máy chủ chưa trả về dữ liệu hợp lệ. Thử lại sau nhé.")
        }
        return (http, result)
    }

    func request(_ endpoint: String, query: [String: String] = [:], body: Object? = nil) async throws -> Object {
        let expected = epoch
        try check(expected)
        if let current = active, current.cookie.expires <= now() {
            if current.authenticated { try expire() }
            active = nil
        }
        let sent = active
        let retry = MobileFailure("Chưa xác nhận được phiên. Hãy thử lại.")
        guard endpoint != "logout", endpoint == "session" ||
            (endpoint == "login" ? sent?.authenticated == false : sent?.owner != nil) else { throw retry }
        let http: HTTPURLResponse, result: Object
        do { (http, result) = try await exchange(endpoint, query:query, body:body, access:sent) }
        catch { try check(expected); throw error }
        try check(expected)
        let detail = result.object("error"), code = detail.text("code")
        guard (200..<300).contains(http.statusCode) else {
            let message = detail.text("message").nonempty ?? "Chưa thể thực hiện. Hãy thử lại."
            if sent?.authenticated == true {
                if http.statusCode == 403 && code == "ACCOUNT_BLOCKED" { try expire(message) }
                let denied = ["AUTH_REQUIRED", "AUTH_EXPIRED", "SESSION_REVOKED"].contains(code)
                if endpoint == "session" {
                    if (400..<500).contains(http.statusCode) && (denied || http.statusCode == 401) { try expire() }
                } else if http.statusCode == 401 || denied || code == "CSRF_REJECTED" {
                    // Refresh CSRF with a read. Never replay a write on uncertain results.
                    _ = try await request("session")
                    throw MobileFailure("Chưa thể thực hiện. Hãy kiểm tra rồi thử lại.")
                }
            }
            throw MobileFailure(message)
        }
        let header = http.value(forHTTPHeaderField:"Set-Cookie")
        let received = header.flatMap { SessionCookie.parse($0, now:now()) }
        if ["session", "bootstrap", "login"].contains(endpoint) {
            guard http.statusCode == 200, let value = result["authenticated"] as? NSNumber,
                  CFGetTypeID(value) == CFBooleanGetTypeID(), !result.text("csrfToken").clean.isEmpty else { throw retry }
            let authenticated = value.boolValue
            if sent?.authenticated == true && !authenticated {
                if endpoint == "session" { try expire() }
                // A failed upstream refresh can produce a guest bootstrap. Check
                // the original session independently before discarding anything.
                _ = try await request("session")
                throw retry
            }
            let owner = authenticated ? Person(result.object("user")).id.clean.nonempty : nil
            guard !authenticated || (owner != nil && (sent?.owner == nil || owner == sent?.owner)) else { throw retry }
            // A newer verification may already have refreshed the live CSRF token.
            guard sent?.csrf == active?.csrf else { throw retry }
            let fallback = header == nil && sent?.authenticated == authenticated ? active?.cookie : nil
            guard let cookie = received ?? fallback, cookie.expires > now(), cookie.expires != .distantFuture else { throw retry }
            if endpoint == "login" {
                guard authenticated, cookie.value != sent?.cookie.value else { throw retry }
            } else if authenticated {
                guard sent?.authenticated == true, cookie.value == sent?.cookie.value else { throw retry }
            }
            if sent?.cookie.value != cookie.value || sent?.owner != owner { epoch += 1 }
            active = Access(cookie:cookie, csrf:result.text("csrfToken"), owner:owner, authenticated:authenticated)
            if authenticated { persist(cookie) }
        } else if let cookie = received, let current = active, current.authenticated,
                  cookie.value == current.cookie.value, cookie.expires > current.cookie.expires,
                  result["authenticated"] as? Bool != false {
            // Ordinary reads/writes may extend the same session, never replace it.
            active?.cookie = cookie
            persist(cookie)
        }
        return result
    }
}

struct Person: Identifiable, Equatable {
    var id: String, name: String, username: String, avatar: String
    var localAvatar:String?
    init(_ raw: Object) {
        id = raw.text("id").nonempty ?? raw.text("uid")
        username = raw.text("username")
        name = raw.text("name").nonempty ?? raw.text("displayName").nonempty ?? username.nonempty ?? "Bạn Locket"
        avatar = raw.text("avatar").nonempty ?? raw.text("avatarUrl")
    }
    var initials: String { name.split(separator: " ").suffix(2).compactMap { $0.first }.map(String.init).joined().uppercased() }
}
extension String {
    var clean: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    var nonempty: String? { isEmpty ? nil : self }
    var https: URL? {
        guard let url = URL(string: self), url.scheme == "https", url.host != nil, url.user == nil, url.password == nil else { return nil }
        return url
    }
    var relative: String {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = iso.date(from: self) ?? ISO8601DateFormatter().date(from: self) {
            let elapsed = max(0,Int(-date.timeIntervalSinceNow))
            if elapsed < 60 { return "Vừa xong" }
            if elapsed < 3600 { return "\(elapsed/60) phút trước" }
            if elapsed < 86400 { return "\(elapsed/3600) giờ trước" }
            let df = DateFormatter(); df.dateFormat = "dd/MM/yyyy"; return df.string(from: date)
        }
        return ""
    }
}
struct Moment: Identifiable, Equatable {
    var id: String, userId: String, name: String, avatar: String, image: String, video: String, caption: String, date: String
    var local: String?
    init(_ raw: Object, art: String? = nil) {
        id = raw.text("id"); userId = raw.text("userId"); name = raw.text("userName"); avatar = raw.text("avatar")
        image = raw.text("imageUrl"); video = raw.text("videoUrl"); caption = raw.text("caption"); date = raw.text("createdAt"); local = art
    }
    var author: Person { Person(["id": userId, "name":name, "avatar":avatar]) }
}
struct ContactThread: Identifiable {
    let id: String, peer: String, text: String, date: String, unread: Int, group: Bool
    init(_ raw: Object) {
        id = raw.text("id").nonempty ?? raw.text("conversationId"); peer = raw.text("peerId"); text = raw.text("lastMessage")
        date = raw.text("updatedAt"); unread = raw.int("unreadCount"); group = raw.flag("isGroup")
    }
}
struct ChatLine: Identifiable {
    var id: String, text: String, isMe: Bool, date: String
    init(_ raw: Object, sent: Bool = false) {
        id = raw.text("id").nonempty ?? UUID().uuidString; text = raw.text("text"); date = raw.text("createdAt"); isMe = sent || raw.flag("isMe")
    }
}
enum TimelineFilter: String {
    case latest = "feed", mine = "history"

    func query(owner: String, cursor: String?) -> [String:String] {
        var params = ["limit": self == .mine ? "30" : "18"]
        if self == .mine { params["userId"] = owner }
        if let cursor = cursor { params["cursor"] = cursor }
        return params
    }
}

// These controls belong only to the open account's in-memory timeline. Neither
// the search text nor the presentation mode is part of a server request.
struct MomentSearch {
    enum Period { case all, today, week }
    var expanded = false
    var grid = false
    var query = ""
    var period: Period = .all
    var videosOnly = false
    var active: Bool { period != .all || videosOnly || !query.clean.isEmpty }
    var allowsPrefetch: Bool { !grid && !expanded && !active }

    mutating func clear(close: Bool = false) {
        self = MomentSearch(expanded:expanded && !close,grid:grid)
    }

    private static func fold(_ value: String) -> String {
        value.folding(options:[.caseInsensitive,.diacriticInsensitive],locale:Locale(identifier:"en_US_POSIX"))
            .replacingOccurrences(of:"đ",with:"d")
            .split(whereSeparator: { $0.isWhitespace }).joined(separator:" ")
    }

    func results(in page: PageData, owner: Person?, friends: [Person],
                 now: Date = Date(), calendar: Calendar = .current) -> PageData {
        guard active else { return page }
        let phrase = Self.fold(query)
        let authors = Dictionary(friends.map { ($0.id, $0.name) },uniquingKeysWith:{ first, _ in first })
        let today = calendar.startOfDay(for:now)
        let start = calendar.date(byAdding:.day,value:period == .week ? -6 : 0,to:today)
        let end = calendar.date(byAdding:.day,value:1,to:today)
        let iso = ISO8601DateFormatter(), fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
        let matches = page.items.filter { photo in
            if videosOnly && photo.video.https == nil { return false }
            if period != .all {
                guard let start = start, let end = end,
                      let date = fractional.date(from:photo.date) ?? iso.date(from:photo.date),
                      date >= start && date < end else { return false }
            }
            if phrase.isEmpty || Self.fold(photo.caption).contains(phrase) { return true }
            if let owner = owner, owner.id == photo.userId {
                return "ban".contains(phrase) || Self.fold(owner.name).contains(phrase)
            }
            return Self.fold(authors[photo.userId] ?? photo.author.name).contains(phrase)
        }
        return PageData(items:matches,loaded:page.loaded)
    }
}

// The latest endpoint supplies a sync token. Only a history cursor can
// continue into older photos, and the home archive must not filter by owner.
struct FeedRequest: Hashable {
    enum Source: String { case latest = "feed", archive = "history" }
    var source: Source = .latest
    var cursor: String?
    var query: [String:String] {
        var params = ["limit":"18"]
        params["cursor"] = cursor
        return params
    }
}

struct PageData {
    var items: [Moment] = []
    var cursor: String?
    var loaded = false
    private(set) var nextFeedPage: FeedRequest?
    private(set) var seenFeedPages = Set<FeedRequest>()

    func neighbor(of id: String, step: Int) -> Moment? {
        guard let index = items.firstIndex(where: { $0.id == id }),
              step == 1 || step == -1, items.indices.contains(index + step) else { return nil }
        return items[index + step]
    }

    mutating func applyFeed(_ raw: Object, request: FeedRequest = FeedRequest()) throws {
        let first = request == FeedRequest()
        guard first || request == nextFeedPage else { throw CancellationError() }
        try apply(raw,more:!first)
        if first { seenFeedPages.removeAll() }
        seenFeedPages.insert(request)
        nextFeedPage = nil
        if let token = cursor, token.utf8.count <= 4096, !token.clean.isEmpty {
            let next = FeedRequest(source:request.source,cursor:token)
            if !seenFeedPages.contains(next) { nextFeedPage = next }
        }
        // A missing or repeated sync token ends the latest feed only.
        // History has an independent first page, even if hasMore was stale.
        if nextFeedPage == nil && request.source == .latest {
            nextFeedPage = FeedRequest(source:.archive)
        }
    }

    // Older servers can return a mixed history even when the first rows all
    // belong to this account. Never reuse its cursor without the owner marker.
    func bootstrapHistory(_ raw: Object, owner: String, inFlight: Bool) -> PageData? {
        guard !loaded, items.isEmpty, cursor == nil, !inFlight,
              !owner.clean.isEmpty, raw.text("ownerId") == owner,
              raw["error"] == nil || raw["error"] is NSNull,
              raw["warning"] == nil || raw["warning"] is NSNull,
              let rows = raw["moments"] as? [Object], rows.count <= 30,
              rows.allSatisfy({ $0.text("userId") == owner && !$0.text("id").clean.isEmpty }),
              let hasMore = raw["hasMore"] as? NSNumber,
              CFGetTypeID(hasMore) == CFBooleanGetTypeID() else { return nil }
        if hasMore.boolValue {
            let next = raw.text("cursor")
            guard !rows.isEmpty, !next.isEmpty, next.utf8.count <= 4096,
                  next.rangeOfCharacter(from:.whitespacesAndNewlines.union(.controlCharacters)) == nil else { return nil }
        } else if let next = raw["cursor"], !(next is NSNull) { return nil }
        var page = PageData()
        guard (try? page.apply(raw,authorID:owner)) != nil else { return nil }
        return page
    }

    mutating func apply(_ raw: Object, more: Bool = false, authorID: String? = nil) throws {
        guard raw["moments"] is [Object] else { throw MobileFailure("Chưa tải được ảnh. Kéo xuống để thử lại.") }
        var unique = Set(more ? items.map(\.id) : [])
        // Filter before deduplication so another author cannot mask an owner's entry.
        let next = raw.rows("moments").compactMap { row -> Moment? in
            if let authorID = authorID, row.text("userId") != authorID { return nil }
            let moment = Moment(row)
            guard !moment.id.isEmpty, unique.insert(moment.id).inserted else { return nil }
            return moment
        }
        items = more ? items + next : next
        let key = raw.text("cursor").nonempty
        cursor = raw.flag("hasMore") && (!more || key != cursor) ? key : nil; loaded = true
    }
}
