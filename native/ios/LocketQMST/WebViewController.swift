import AVFoundation
import CoreFoundation
import UIKit
import WebKit

final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var startPage = "camera"
    private static let home = URL(string: "https://locketqmst.vercel.app/#feed")!
    private static let maxDownloadSize = 128 * 1024 * 1024
    private static let obsidian = UIColor.qmstPage
    private static let champagneGold = UIColor(red: 232.0 / 255.0, green: 198.0 / 255.0, blue: 112.0 / 255.0, alpha: 1)
    private static let onChampagneGold = UIColor(red: 20.0 / 255.0, green: 18.0 / 255.0, blue: 12.0 / 255.0, alpha: 1)
    private var webView: WKWebView!
    private let errorPanel = UIStackView()
    private var currentTransfer: Transfer?
    private var transferTimeout: Timer?
    private var sharedDirectories = Set<URL>()

    private struct Transfer {
        let id: String
        let expectedSize: Int
        let directory: URL
        let file: URL
        let handle: FileHandle
        var receivedSize: Int = 0
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.obsidian
        let content = WKUserContentController()
        content.add(WeakMessageHandler(self), name: "locketNative")
        if let scriptURL = Bundle.main.url(forResource: "native-bridge", withExtension: "js"),
           let script = try? String(contentsOf: scriptURL, encoding: .utf8) {
            let coloredScript = script.replacingOccurrences(of:"/*QMST_LIGHT*/false",with:lightScriptValue)
            content.addUserScript(WKUserScript(source:coloredScript,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.userContentController = content
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.showsVerticalScrollIndicator = false
        webView.scrollView.showsHorizontalScrollIndicator = false
        webView.allowsBackForwardNavigationGestures = true
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor)
        ])
        configureErrorPanel()
        let route = ["camera", "notifications", "rollcall", "profile", "chat", "settings", "streak", "friends"].contains(startPage) ? startPage : "camera"
        let path = startPage == "recap" ? "?tool=recap#profile" : startPage == "booth" ? "?tool=booth#camera" : "#" + route
        webView.load(URLRequest(url: URL(string: "https://locketqmst.vercel.app/" + path)!))
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .default }

    private func configureErrorPanel() {
        errorPanel.axis = .vertical
        errorPanel.alignment = .center
        errorPanel.spacing = 18
        errorPanel.translatesAutoresizingMaskIntoConstraints = false
        errorPanel.backgroundColor = view.backgroundColor
        let label = UILabel()
        label.text = "Chưa thể mở LocketQMST.\nBạn kiểm tra kết nối mạng rồi thử lại nhé."
        label.font = .preferredFont(forTextStyle: .body)
        label.textColor = .label
        label.numberOfLines = 0
        label.textAlignment = .center
        let retry = UIButton(type: .system)
        retry.setTitle("Thử lại", for: .normal)
        retry.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        retry.backgroundColor = Self.champagneGold
        retry.setTitleColor(Self.onChampagneGold, for: .normal)
        retry.layer.cornerRadius = 12
        retry.widthAnchor.constraint(greaterThanOrEqualToConstant: 130).isActive = true
        retry.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        retry.addTarget(self, action: #selector(retryLoading), for: .touchUpInside)
        errorPanel.addArrangedSubview(label)
        errorPanel.addArrangedSubview(retry)
        view.addSubview(errorPanel)
        NSLayoutConstraint.activate([
            errorPanel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            errorPanel.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            errorPanel.widthAnchor.constraint(lessThanOrEqualTo: view.safeAreaLayoutGuide.widthAnchor, constant: -40)
        ])
        errorPanel.isHidden = true
    }

    @objc private func retryLoading() {
        errorPanel.isHidden = true
        let url = webView.url.flatMap { isTrusted($0) ? $0 : nil } ?? Self.home
        webView.load(URLRequest(url: url))
    }

    private func isTrusted(_ url: URL) -> Bool {
        url.user == nil && url.password == nil && url.scheme?.lowercased() == "https" && url.host?.lowercased() == Self.home.host && (url.port == nil || url.port == 443)
    }

    private func isTrusted(_ origin: WKSecurityOrigin) -> Bool {
        origin.protocol.lowercased() == "https" && origin.host.lowercased() == Self.home.host && (origin.port == 0 || origin.port == 443)
    }

    private func openExternal(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(), ["https", "http", "mailto", "tel"].contains(scheme) else { return }
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if isTrusted(url) {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if navigationAction.targetFrame?.isMainFrame != false { openExternal(url) }
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = navigationAction.request.url else { return nil }
        if isTrusted(url) { webView.load(navigationAction.request) } else { openExternal(url) }
        return nil
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        cancelTransfer(error: "Trang đã chuyển. Bạn thử tải lại tệp nhé.")
    }

    private var lightScriptValue: String { traitCollection.userInterfaceStyle == .light ? "true" : "false" }
    private func updateAppearance() {
        guard let web = webView, let page = web.url, isTrusted(page) else { return }
        web.evaluateJavaScript("window.__qmstSetLight && window.__qmstSetLight(" + lightScriptValue + ")",completionHandler:nil)
    }
    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        if traitCollection.hasDifferentColorAppearance(comparedTo:previousTraitCollection) { updateAppearance() }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        errorPanel.isHidden = true
        updateAppearance()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showLoadError(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showLoadError(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    private func showLoadError(_ error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { errorPanel.isHidden = false }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        guard frame.isMainFrame, isTrusted(origin) else { decisionHandler(.deny); return }
        guard type == .camera else { decisionHandler(.deny); return }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: decisionHandler(.grant)
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async { decisionHandler(granted ? .grant : .deny) }
            }
        default: decisionHandler(.deny)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "locketNative", message.frameInfo.isMainFrame, isTrusted(message.frameInfo.securityOrigin),
              let body = message.body as? [String: Any], let type = body["type"] as? String,
              let id = body["id"] as? String, !id.isEmpty, id.count <= 100,
              id.unicodeScalars.allSatisfy({ CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_" }) else { return }
        switch type {
        case "begin": beginTransfer(id: id, body: body)
        case "chunk": appendTransfer(id: id, body: body)
        case "end": finishTransfer(id: id)
        case "cancel":
            if currentTransfer?.id == id { cancelTransfer(error: "Đã hủy tải tệp.") }
        default: break
        }
    }

    private func beginTransfer(id: String, body: [String: Any]) {
        guard currentTransfer == nil, presentedViewController == nil else { sendResult(id, error: "Bạn hoàn tất lưu tệp đang mở trước nhé."); return }
        guard let size = body["size"] as? NSNumber, CFGetTypeID(size) != CFBooleanGetTypeID(),
              size.doubleValue.isFinite, size.doubleValue.rounded() == size.doubleValue,
              size.doubleValue >= 0, size.doubleValue <= Double(Self.maxDownloadSize) else {
            sendResult(id, error: "Tệp quá lớn để lưu trong ứng dụng."); return
        }
        let rawName = (body["name"] as? String ?? "LocketQMST").replacingOccurrences(of: "\\", with: "/")
        let lastName = rawName.components(separatedBy: "/").last ?? "LocketQMST"
        let cleaned = String(lastName.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) || $0 == ":" ? "_" : String($0) }.joined().prefix(180))
        let name = cleaned.isEmpty || cleaned == "." || cleaned == ".." ? "LocketQMST" : cleaned
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("LocketQMST-" + UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent(name, isDirectory: false)
            guard FileManager.default.createFile(atPath: file.path, contents: nil) else { throw CocoaError(.fileWriteUnknown) }
            let handle = try FileHandle(forWritingTo: file)
            currentTransfer = Transfer(id: id, expectedSize: size.intValue, directory: directory, file: file, handle: handle)
            resetTransferTimeout()
        } catch {
            try? FileManager.default.removeItem(at: directory)
            sendResult(id, error: "Chưa thể tạo tệp. Bạn thử lại nhé.")
        }
    }

    private func appendTransfer(id: String, body: [String: Any]) {
        guard var transfer = currentTransfer, transfer.id == id else { return }
        guard let encoded = body["data"] as? String, encoded.count <= 262_144,
              let bytes = Data(base64Encoded: encoded), !bytes.isEmpty,
              transfer.receivedSize + bytes.count <= transfer.expectedSize else {
            cancelTransfer(error: "Tệp tải chưa đầy đủ. Bạn thử lại nhé."); return
        }
        do {
            try transfer.handle.write(contentsOf: bytes)
            transfer.receivedSize += bytes.count
            currentTransfer = transfer
            resetTransferTimeout()
        } catch { cancelTransfer(error: "Chưa thể ghi tệp. Bạn kiểm tra dung lượng trống nhé.") }
    }

    private func finishTransfer(id: String) {
        guard let transfer = currentTransfer, transfer.id == id else { return }
        guard transfer.receivedSize == transfer.expectedSize else { cancelTransfer(error: "Tệp tải chưa đầy đủ. Bạn thử lại nhé."); return }
        do { try transfer.handle.close() } catch { cancelTransfer(error: "Chưa thể hoàn tất tệp. Bạn thử lại nhé."); return }
        currentTransfer = nil
        transferTimeout?.invalidate()
        transferTimeout = nil
        guard presentedViewController == nil else {
            try? FileManager.default.removeItem(at: transfer.directory)
            sendResult(id, error: "Bạn đóng hộp thoại đang mở rồi thử lại nhé.")
            return
        }
        sharedDirectories.insert(transfer.directory)
        let sheet = UIActivityViewController(activityItems: [transfer.file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        sheet.completionWithItemsHandler = { [weak self] _, _, _, activityError in
            DispatchQueue.main.async {
                try? FileManager.default.removeItem(at: transfer.directory)
                self?.sharedDirectories.remove(transfer.directory)
                self?.sendResult(id, error: activityError == nil ? nil : "Chưa thể lưu tệp. Bạn thử lại nhé.")
            }
        }
        present(sheet, animated: true)
    }

    private func resetTransferTimeout() {
        transferTimeout?.invalidate()
        transferTimeout = Timer.scheduledTimer(withTimeInterval: 90, repeats: false) { [weak self] _ in
            self?.cancelTransfer(error: "Tải tệp bị gián đoạn. Bạn thử lại nhé.")
        }
    }

    private func cancelTransfer(error: String) {
        guard let transfer = currentTransfer else { return }
        try? transfer.handle.close()
        try? FileManager.default.removeItem(at: transfer.directory)
        currentTransfer = nil
        transferTimeout?.invalidate()
        transferTimeout = nil
        sendResult(transfer.id, error: error)
    }

    private func sendResult(_ id: String, error: String?) {
        let argumentsArray: [Any] = [id, error.map { $0 as Any } ?? NSNull()]
        guard let data = try? JSONSerialization.data(withJSONObject: argumentsArray),
              let arguments = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.__locketNativeResult && window.__locketNativeResult.apply(null, " + arguments + ")", completionHandler: nil)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: "LocketQMST", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Đóng", style: .default) { _ in completionHandler() })
        guard presentedViewController == nil else { completionHandler(); return }
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: "LocketQMST", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Hủy", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Đồng ý", style: .default) { _ in completionHandler(true) })
        guard presentedViewController == nil else { completionHandler(false); return }
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: "LocketQMST", message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Hủy", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "Đồng ý", style: .default) { [weak alert] _ in completionHandler(alert?.textFields?.first?.text) })
        guard presentedViewController == nil else { completionHandler(nil); return }
        present(alert, animated: true)
    }

    deinit {
        transferTimeout?.invalidate()
        if let transfer = currentTransfer { try? transfer.handle.close(); try? FileManager.default.removeItem(at: transfer.directory) }
        for directory in sharedDirectories { try? FileManager.default.removeItem(at: directory) }
    }
}

private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var delegate: WKScriptMessageHandler?
    init(_ delegate: WKScriptMessageHandler) { self.delegate = delegate }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        delegate?.userContentController(userContentController, didReceive: message)
    }
}
