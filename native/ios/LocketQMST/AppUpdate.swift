import Foundation
import CryptoKit
#if os(iOS)
import SwiftUI
import UIKit
#endif

struct AppRelease: Decodable {
    struct Package: Decodable {
        let bytes: Int
        let sha256: String
    }
    let version: String
    let build: Int
    let ios: Package
    static let base = URL(string:"https://locketqmst.vercel.app/downloads/")!
    var filename: String { "LocketQMST-\(version)-unsigned.ipa" }
    static func available(_ data: Data, installed: Int) throws -> AppRelease? {
        guard data.count <= 16384 else { throw URLError(.cannotParseResponse) }
        let r = try JSONDecoder().decode(Self.self, from:data)
        guard r.version.range(of:#"\A[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z"#,options:.regularExpression) != nil,
              (1...2147483647).contains(r.build), (1...104857600).contains(r.ios.bytes),
              r.ios.sha256.range(of:#"\A[a-f0-9]{64}\z"#,options:.regularExpression) != nil
        else { throw URLError(.cannotParseResponse) }
        return r.build > installed ? r : nil
    }
    func matches(_ data:Data) -> Bool {
        data.count == ios.bytes && SHA256.hash(data:data).map { String(format:"%02x",$0) }.joined() == ios.sha256
    }
    static func latest(installed: Int) async throws -> AppRelease? {
        let data = try await ReleaseRequest.read("latest.json", limit:16384, timeout:8)
        return try available(data,installed:installed)
    }
    static var folder: URL {
        FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("QMSTUpdates",isDirectory:true)
    }
    func package() async throws -> URL {
        let cache = Self.folder.appendingPathComponent(filename)
        if let previous = try? Data(contentsOf:cache,options:.mappedIfSafe), matches(previous) { return cache }
        let bytes = try await ReleaseRequest.read(filename,limit:ios.bytes,timeout:120)
        guard matches(bytes) else { throw URLError(.cannotDecodeContentData) }
        try Task.checkCancellation()
        try FileManager.default.createDirectory(at:Self.folder,withIntermediateDirectories:true)
        try bytes.write(to:cache,options:.atomic)
        return cache
    }
}

// The update feed is public. Never send account cookies or follow download redirects.
private final class ReleaseRequest: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,
                    newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void) { completionHandler(nil) }
    static func read(_ name:String,limit:Int,timeout:TimeInterval) async throws -> Data {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil; config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil; config.urlCache = nil
        config.timeoutIntervalForResource = timeout
        let session = URLSession(configuration:config,delegate:ReleaseRequest(),delegateQueue:nil)
        defer { session.finishTasksAndInvalidate() }
        let url = AppRelease.base.appendingPathComponent(name)
        let (file,response) = try await session.download(from:url)
        defer { try? FileManager.default.removeItem(at:file) }
        guard (response as? HTTPURLResponse)?.statusCode == 200, response.url == url,
              let size = try file.resourceValues(forKeys:[.fileSizeKey]).fileSize, size > 0, size <= limit
        else { throw URLError(.badServerResponse) }
        return try Data(contentsOf:file, options:.mappedIfSafe)
    }
}

#if os(iOS)
private struct InstallerSheet: UIViewControllerRepresentable, Identifiable {
    let id: URL
    func makeUIViewController(context:Context) -> UIActivityViewController {
        UIActivityViewController(activityItems:[id], applicationActivities:nil)
    }
    func updateUIViewController(_ controller:UIActivityViewController,context:Context) {}
}

struct UpdatePrompt: View {
    let automatic: Bool
    @State private var checking = false
    @State private var downloading = false
    @State private var lastCheck = Date.distantPast
    @State private var offer: AppRelease?
    @State private var installer: InstallerSheet?
    @State private var message = ""
    @State private var showing = false

    var body: some View {
        Group {
            if automatic { Color.clear.allowsHitTesting(false) }
            else {
                Button { Task { await check() } } label: {
                    Label(checking ? "Đang kiểm tra…" : "Kiểm tra cập nhật", systemImage:"arrow.down.circle")
                        .frame(maxWidth:.infinity, alignment:.leading).padding(16)
                        .background(Color.panel,in:RoundedRectangle(cornerRadius:18))
                }.disabled(checking || downloading)
            }
        }
        .task { if automatic { await check() } }
        .onReceive(NotificationCenter.default.publisher(for:UIApplication.willEnterForegroundNotification)) { _ in
            if automatic && Date().timeIntervalSince(lastCheck) > 3600 { Task { await check() } }
        }
        .alert(offer.map { "LocketQMST " + $0.version } ?? "Cập nhật ứng dụng", isPresented:$showing) {
            if let next = offer {
                Button("Cập nhật") { Task { await prepare(next) } }
                Button("Để sau",role:.cancel) { offer = nil }
            } else { Button("Đóng",role:.cancel) {} }
        } message: { Text(message) }
        .sheet(item:$installer) { sheet in sheet }
        .overlay {
            if downloading {
                ProgressView("Đang tải bản cập nhật…").padding(20).background(.regularMaterial, in:RoundedRectangle(cornerRadius:18))
            }
        }
    }
    @MainActor private func check() async {
        guard !checking, !showing, !downloading, installer == nil,
              let buildText = Bundle.main.infoDictionary?["CFBundleVersion"] as? String, let build = Int(buildText) else { return }
        #if targetEnvironment(simulator)
        if ProcessInfo.processInfo.environment["QMST_SCREEN"] != nil { return }
        #endif
        checking = true; lastCheck = Date(); defer { checking = false }
        do {
            offer = try await AppRelease.latest(installed:build)
            if offer == nil {
                if automatic { return }
                message = "Bạn đang dùng phiên bản mới nhất."
            } else {
                message = "Đã có bản mới. Chạm Cập nhật để tải IPA, sau đó chọn KSign hoặc Lưu vào Tệp. Bạn cần ký và xác nhận cài đặt."
            }
        } catch {
            if automatic || Task.isCancelled { return }
            offer = nil; message = "Chưa kiểm tra được bản mới. Hãy kiểm tra kết nối rồi thử lại."
        }
        showing = true
    }
    @MainActor private func prepare(_ next:AppRelease) async {
        guard !downloading else { return }
        downloading = true; defer { downloading = false }
        do { installer = InstallerSheet(id:try await next.package()); offer = nil }
        catch { message = "Chưa tải được tệp IPA hợp lệ. Kiểm tra mạng và dung lượng trống rồi thử lại."; showing = true }
    }
}
#endif
