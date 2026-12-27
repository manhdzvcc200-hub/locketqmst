// swiftc native/ios/LocketQMST/MobileAPI.swift native/ios/Tests/PersistentSessionTests.swift -o "$TMPDIR/qmst-session" && "$TMPDIR/qmst-session"
// No Keychain, WebKit, network or real accounts are touched by these tests.
import Foundation

@MainActor private final class TestVault: SessionVault {
    var saved: SessionCookie?
    var inaccessible = false
    func load() async throws -> SessionCookie? {
        if inaccessible { throw MobileFailure("Locked") }
        return saved
    }
    func save(_ cookie: SessionCookie) throws {
        if inaccessible { throw MobileFailure("Locked") }
        saved = cookie
    }
    func clear() { saved = nil }
}

@main @MainActor struct PersistentSessionTests {
    static let member = String(repeating:"a", count:64)
    static let guest = String(repeating:"b", count:64)
    static let account: Object = ["authenticated":true, "user":["id":"fake"], "csrfToken":"fresh"]
    static let anonymous: Object = ["authenticated":false, "csrfToken":"challenge"]
    static func header(_ value: String) -> String {
        "luma_session=" + value + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000; Secure"
    }
    static func reply(_ request: URLRequest, _ body: Object, _ cookie: String? = nil,
                      status: Int = 200) throws -> (Data, URLResponse) {
        precondition(request.url?.host == "locketqmst.vercel.app" && request.url?.scheme == "https")
        precondition(!request.httpShouldHandleCookies)
        let headers = cookie.map { ["Set-Cookie":header($0)] }
        return (try JSONSerialization.data(withJSONObject:body), HTTPURLResponse(url:request.url!, statusCode:status,
                                                                               httpVersion:nil, headerFields:headers)!)
    }
    static func rejected(expired: Bool = false, _ work: () async throws -> Void) async throws {
        do { try await work(); preconditionFailure("Unexpected success") }
        catch let failure as MobileFailure { precondition(failure.expired == expired) }
    }
    static func main() async throws {
        let vault = TestVault()
        var now = Date(timeIntervalSince1970:1_700_000_000)
        for bad in [header(member) + "; Domain=example.org", header(member) + "; Max-Age=3",
                    header(member).replacingOccurrences(of:"; Secure",with:""), header("bad"),
                    header(member).replacingOccurrences(of:"2592000",with:"0")] {
            precondition(SessionCookie.parse(bad,now:now) == nil)
        }
        let first = MobileAPI(vault:vault, now:{now}) { req in
            precondition(vault.saved == nil)
            if req.url?.path == "/api/session" {
                precondition(req.value(forHTTPHeaderField:"Cookie") == nil)
                return try reply(req, anonymous, guest)
            }
            precondition(req.httpMethod == "POST" && req.url?.path == "/api/login")
            precondition(req.value(forHTTPHeaderField:"Cookie") == "luma_session=" + guest)
            precondition(req.value(forHTTPHeaderField:"X-CSRF-Token") == "challenge")
            return try reply(req, account, member)
        }
        let empty = try await first.resumeSession()
        precondition(empty == nil)
        _ = try await first.request("session")
        precondition(vault.saved == nil)
        _ = try await first.request("login",body:[:])
        let original = vault.saved!
        precondition(original.value == member && original.expires == now.addingTimeInterval(2_592_000))

        // Cold starts consult the original cookie even after transient failures.
        now.addTimeInterval(120)
        var sessions = 0, writes = 0
        let next = MobileAPI(vault:vault, now:{now}) { req in
            precondition(req.value(forHTTPHeaderField:"Cookie") == original.header)
            switch req.url?.path {
            case "/api/session":
                sessions += 1
                if sessions == 1 { throw URLError(.notConnectedToInternet) }
                if sessions == 2 { return try reply(req, anonymous, guest, status:503) }
                if sessions == 3 { return try reply(req, ["authenticated":0, "csrfToken":"bad"], guest) }
                precondition(req.httpMethod == "GET")
                var valid = account
                valid["csrfToken"] = "fresh-\(sessions)"
                return try reply(req, valid, member)
            case "/api/bootstrap": return try reply(req, anonymous, guest)
            case "/api/reaction":
                writes += 1
                precondition(req.value(forHTTPHeaderField:"X-CSRF-Token") == "fresh-\(sessions)")
                return try reply(req,["error":["code":"CSRF_REJECTED"]],guest,status:403)
            case "/api/feed": return try reply(req,["error":["code":"AUTH_EXPIRED"]],guest,status:401)
            case "/api/logout":
                precondition(vault.saved == nil)
                throw URLError(.notConnectedToInternet)
            default: preconditionFailure("Unexpected request")
            }
        }
        vault.inaccessible = true
        try await rejected { _ = try await next.resumeSession() }
        vault.inaccessible = false
        for _ in 0..<3 {
            try await rejected { _ = try await next.resumeSession() }
            precondition(vault.saved == original)
        }
        let restored = try await next.resumeSession()
        precondition(restored?.object("user").text("id") == "fake" && vault.saved!.expires > original.expires)
        try await rejected { _ = try await next.request("bootstrap") }
        try await rejected { _ = try await next.request("reaction",body:[:]) }
        try await rejected { _ = try await next.request("feed") }
        precondition(sessions == 7 && writes == 1 && vault.saved?.value == member)
        let logout = next.clear()
        precondition(vault.saved == nil)
        let confirmed = await logout()
        let afterLogout = try await next.resumeSession()
        precondition(!confirmed && afterLogout == nil)

        for status in [200,401,403] {
            vault.saved = original
            let revoked = MobileAPI(vault:vault,now:{now}) { req in
                let data: Object = status == 200 ? anonymous : ["error":["code":status == 401 ? "AUTH_REQUIRED":"ACCOUNT_BLOCKED"]]
                return try reply(req,data,guest,status:status)
            }
            try await rejected(expired:true) { _ = try await revoked.resumeSession() }
            precondition(vault.saved == nil)
        }
        vault.saved = original
        var pending: CheckedContinuation<Void,Never>?
        let racing = MobileAPI(vault:vault,now:{now}) { req in
            await withCheckedContinuation { pending = $0 }
            return try reply(req,account,member)
        }
        let delayed = Task { try await racing.resumeSession() }
        while pending == nil { await Task.yield() }
        _ = racing.clear()
        pending?.resume()
        do { _ = try await delayed.value; preconditionFailure("Late response restored the account") }
        catch is CancellationError {}
        precondition(vault.saved == nil)
        now = original.expires
        vault.saved = original
        let expired = try await next.resumeSession()
        precondition(expired == nil && vault.saved == nil)
        print("Persistent session tests passed")
    }
}
