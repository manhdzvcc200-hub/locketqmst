import Foundation
import WebKit

// All first-party reads and writes use the same HTTPS origin as the existing app.
// The OS owns the cookie jar. No passwords or API responses go to UserDefaults.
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

@MainActor final class MobileAPI {
    static let origin = "https://locketqmst.vercel.app"
    private static let home = URL(string: origin + "/")!
    private let session: URLSession
    private var csrf = ""
    private var epoch = 0
    private let cookies = WKWebsiteDataStore.default().httpCookieStore
    init() {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.timeoutIntervalForRequest = 22
        configuration.timeoutIntervalForResource = 50
        session = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }
    private func sessionCookies() async -> [HTTPCookie] {
        let stored: [HTTPCookie] = await withCheckedContinuation { done in cookies.getAllCookies { done.resume(returning: $0) } }
        return stored.filter { $0.name == "luma_session" && $0.domain == Self.home.host && $0.path == "/" && ($0.expiresDate ?? .distantFuture) > Date() }
    }
    func hasSession() async -> Bool { !(await sessionCookies()).isEmpty }
    func invalidate() { epoch += 1; csrf = "" }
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
    func clear() async {
        invalidate()
        for cookie in await sessionCookies() {
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in cookies.delete(cookie) { done.resume() } }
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
        if booth {
            let jar = await sessionCookies()
            guard !jar.isEmpty, expected == epoch else { throw CancellationError() }
            for (key, value) in HTTPCookie.requestHeaderFields(with:jar) { req.setValue(value,forHTTPHeaderField:key) }
        }
        let (data,response) = try await session.data(for:req)
        try Task.checkCancellation()
        guard expected == epoch else {throw CancellationError()}
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url == url,
              http.mimeType?.hasPrefix("image/") == true, data.count <= 5*1024*1024 else {throw MobileFailure("Chưa tải được khung này.")}
        return data
    }
    func request(_ endpoint: String, query: [String: String] = [:], body: Object? = nil) async throws -> Object {
        let expected = epoch
        guard !endpoint.contains("."), !endpoint.contains(":"), !endpoint.hasPrefix("/"),
              var parts = URLComponents(string: Self.origin + "/api/" + endpoint) else { throw MobileFailure("Đường dẫn không hợp lệ.") }
        parts.setAPIQuery(query)
        guard let url = parts.url, url.host == Self.home.host else { throw MobileFailure("Đường dẫn không hợp lệ.") }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        let jar = await sessionCookies()
        guard expected == epoch else { throw CancellationError() }
        for (key, value) in HTTPCookie.requestHeaderFields(with: jar) { req.setValue(value, forHTTPHeaderField: key) }
        if let body = body {
            guard !csrf.isEmpty, !jar.isEmpty else { throw MobileFailure("Phiên đã hết hạn. Vui lòng đăng nhập lại.", expired: true) }
            req.httpMethod = "POST"
            req.setValue(Self.origin, forHTTPHeaderField: "Origin")
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue(csrf, forHTTPHeaderField: "X-CSRF-Token")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let data: Data, response: URLResponse
        do { (data, response) = try await session.data(for: req) }
        catch {
            if Task.isCancelled { throw CancellationError() }
            let uncertain = body != nil && !["login", "logout"].contains(endpoint)
            throw MobileFailure(uncertain ? "Chưa có xác nhận từ máy chủ. Kiểm tra trước khi gửi lại nhé." : "Không kết nối được. Kiểm tra mạng rồi thử lại nhé.")
        }
        try Task.checkCancellation()
        guard expected == epoch else { throw CancellationError() }
        guard let http = response as? HTTPURLResponse, http.url?.host == Self.home.host,
              data.count <= 8 * 1024 * 1024, let result = try? JSONSerialization.jsonObject(with: data) as? Object else {
            throw MobileFailure("Máy chủ chưa trả về dữ liệu hợp lệ. Thử lại sau nhé.")
        }
        guard (200..<300).contains(http.statusCode) else {
            let detail = result.object("error"), code = detail.text("code"), message = detail.text("message")
            let expired = endpoint != "login" && (http.statusCode == 401 || ["ACCOUNT_BLOCKED", "CSRF_REJECTED", "AUTH_REQUIRED", "AUTH_EXPIRED"].contains(code))
            throw MobileFailure(message.isEmpty ? "Chưa thể thực hiện. Hãy thử lại." : message, expired: expired)
        }
        if let header = http.value(forHTTPHeaderField: "Set-Cookie"), endpoint != "logout" {
            for cookie in HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: Self.home)
                where cookie.name == "luma_session" && cookie.domain == Self.home.host && cookie.isSecure && cookie.isHTTPOnly && cookie.path == "/" {
                guard expected == epoch else { throw CancellationError() }
                await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in cookies.setCookie(cookie) { done.resume() } }
            }
        }
        guard expected == epoch else { throw CancellationError() }
        if ["bootstrap", "session", "login"].contains(endpoint) {
            guard !result.text("csrfToken").isEmpty, result["authenticated"] is Bool else { throw MobileFailure("Chưa xác nhận được phiên. Hãy thử lại.") }
            csrf = result.text("csrfToken")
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
