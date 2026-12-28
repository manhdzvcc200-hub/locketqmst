import SwiftUI
import PhotosUI
import AVKit
import UniformTypeIdentifiers

struct NativeVideoButton: View {
    @ObservedObject var camera: CaptureEngine
    @Binding var presented: Bool
    let resume: () -> Void
    @EnvironmentObject private var s: MobileStore
    var body: some View {
        Button {
            camera.stop()
            presented = true
        } label: {
            Label("Quay hoặc chọn video",systemImage:"video.fill").frame(minHeight:44).font(.subheadline.bold())
        }.disabled(camera.busy || s.writing)
        .fullScreenCover(isPresented:$presented,onDismiss:resume) {
            NativeVideoScreen().environmentObject(s)
        }
    }
}

// The provider only guarantees access during its completion handler. Keep an
// owned copy for the preview and remove these temporary files on dismissal.
private final class MovieFiles {
    let folder: URL
    let source: URL
    init(copying url:URL) throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(TemporaryMedia.videoPrefix + UUID().uuidString,isDirectory:true)
        folder = root
        source = root.appendingPathComponent("source").appendingPathExtension(url.pathExtension)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:false)
        do { try FileManager.default.copyItem(at:url,to:source) }
        catch { try? FileManager.default.removeItem(at:root); throw error }
    }
    deinit { try? FileManager.default.removeItem(at:folder) }

    func prepare() async throws -> VideoUpload {
        let asset = AVURLAsset(url:source)
        let duration = try await asset.load(.duration)
        guard duration.seconds.isFinite, duration.seconds > 0, duration.seconds <= 30.1 else {
            throw MobileFailure("Hãy chọn video dài tối đa 30 giây.")
        }
        let tracks = try await asset.loadTracks(withMediaType:.video)
        guard !tracks.isEmpty, let export = AVAssetExportSession(asset:asset,presetName:AVAssetExportPreset1280x720),
              export.supportedFileTypes.contains(.mp4) else { throw MobileFailure("Không đọc được định dạng video này.") }
        let movie = folder.appendingPathComponent("video.mp4")
        let cover = folder.appendingPathComponent("cover.jpg")
        export.outputURL = movie
        export.outputFileType = .mp4
        export.metadata = []
        export.metadataItemFilter = AVMetadataItemFilter.forSharing()
        export.shouldOptimizeForNetworkUse = true
        // Some cameras finish a fraction of a frame past the requested limit.
        export.timeRange = CMTimeRange(start:.zero,duration:CMTimeMinimum(duration,CMTime(seconds:30,preferredTimescale:600)))
        await withCheckedContinuation { (done:CheckedContinuation<Void,Never>) in
            export.exportAsynchronously { done.resume() }
        }
        try Task.checkCancellation()
        guard export.status == .completed else { throw MobileFailure("Chưa chuyển được video sang MP4. Hãy chọn video khác.") }
        // The transcoded movie is now independent of our private picker copy.
        try? FileManager.default.removeItem(at:source)
        let result = AVURLAsset(url:movie)
        let length = try await result.load(.duration).seconds
        guard length.isFinite, length > 0, length <= 30 else { throw MobileFailure("Video sau khi xử lý dài quá 30 giây.") }
        let generator = AVAssetImageGenerator(asset:result)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width:1080,height:1080)
        let frame = try generator.copyCGImage(at:.zero,actualTime:nil)
        let image = UIImage(cgImage:frame)
        for quality: CGFloat in [0.86,0.7,0.54,0.36] {
            if let bytes = image.jpegData(compressionQuality:quality), (1...300_000).contains(bytes.count) {
                try bytes.write(to:cover,options:.atomic)
                return VideoUpload(movie:movie,cover:cover,duration:length)
            }
        }
        throw MobileFailure("Chưa tạo được ảnh xem trước dưới 300 KB.")
    }
}

private enum MovieSource: String, Identifiable {
    case camera, library
    var id: String { rawValue }
}

private struct MoviePicker: UIViewControllerRepresentable {
    let source: MovieSource
    let finish: (MovieFiles?, String?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(finish) }
    func makeUIViewController(context: Context) -> UIViewController {
        if source == .camera {
            let camera = UIImagePickerController()
            camera.sourceType = .camera
            camera.mediaTypes = [UTType.movie.identifier]
            camera.cameraCaptureMode = .video
            camera.videoMaximumDuration = 30
            camera.videoQuality = .typeHigh
            camera.delegate = context.coordinator
            return camera
        }
        var config = PHPickerConfiguration()
        config.filter = .videos; config.selectionLimit = 1
        let picker = PHPickerViewController(configuration:config)
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ uiViewController:UIViewController,context: Context) {}
    final class Coordinator: NSObject, UINavigationControllerDelegate, UIImagePickerControllerDelegate, PHPickerViewControllerDelegate {
        let finish: (MovieFiles?,String?) -> Void
        init(_ finish: @escaping (MovieFiles?,String?) -> Void) { self.finish = finish }
        func imagePickerControllerDidCancel(_ picker:UIImagePickerController) { finish(nil,nil) }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey:Any]) {
            let url = info[.mediaURL] as? URL
            DispatchQueue.global(qos:.userInitiated).async { self.copySelection(url) }
        }
        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            guard let provider = results.first?.itemProvider else { finish(nil,nil); return }
            provider.loadFileRepresentation(forTypeIdentifier:UTType.movie.identifier) { url,_ in self.copySelection(url) }
        }
        private func copySelection(_ url:URL?) {
            let files = url.flatMap { try? MovieFiles(copying:$0) }
            DispatchQueue.main.async { self.finish(files,files == nil ? "Không mở được video này. Hãy chọn lại." : nil) }
        }
    }
}

private struct NativeVideoScreen: View {
    @EnvironmentObject private var s: MobileStore
    @Environment(\.dismiss) private var dismiss
    @State private var source: MovieSource?
    @State private var files: MovieFiles?
    @State private var upload: VideoUpload?
    @State private var player: AVPlayer?
    @State private var progress = ""
    @State private var problem = ""
    @State private var caption = ""
    @State private var search = ""
    @State private var people = Set<String>()
    @State private var confirm = false
    private var busy: Bool { !progress.isEmpty || s.writing }
    private var matches: [Person] {
        s.friends.filter { search.clean.isEmpty || $0.name.localizedStandardContains(search.clean) || $0.username.localizedStandardContains(search.clean) }
    }
    var body: some View {
        NavigationView {
            VStack(spacing:12) {
                ScrollView {
                    LazyVStack(spacing:16) {
                        if let video = upload, let preview = player {
                            VideoPlayer(player:preview).frame(height:260).clipShape(RoundedRectangle(cornerRadius:20))
                            Text("MP4 · \(Int(ceil(video.duration))) giây").font(.footnote).foregroundColor(.muted)
                            Button("Chọn video khác") { clearSelection() }.frame(minHeight:44)
                            recipients
                        } else {
                            EmptyPanel(icon:"video.fill",title:"Video của bạn",detail:"Quay hoặc chọn một video dài tối đa 30 giây. Bạn có thể xem lại trước khi gửi.")
                            Button { Task { await record() } } label: { Label("Quay video",systemImage:"record.circle") }.buttonStyle(Press(primary:true))
                            Button { source = .library } label: { Label("Chọn từ thư viện",systemImage:"photo.on.rectangle") }.buttonStyle(Press())
                        }
                    }.padding(18).frame(maxWidth:560)
                }
                if !problem.isEmpty { Text(problem).font(.footnote).foregroundColor(.warningText).padding(.horizontal) }
                if !progress.isEmpty { ProgressView(progress).tint(.gold).padding(.bottom,14) }
                else if upload != nil {
                    Button("Gửi cho \(people.count) bạn") { player?.pause(); confirm = true }
                        .buttonStyle(Press(primary:true)).disabled(people.isEmpty).opacity(people.isEmpty ? 0.45:1).padding(.horizontal,18).padding(.bottom,8)
                }
            }.disabled(busy).background(Color.ink.ignoresSafeArea()).navigationTitle("Video").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement:.cancellationAction) { Button("Đóng") { dismiss() }.disabled(s.writing) } }
        }.navigationViewStyle(.stack).tint(.gold).foregroundColor(.pageText).interactiveDismissDisabled(s.writing)
        .onDisappear { player?.pause() }
        .fullScreenCover(item:$source) { mode in
            MoviePicker(source:mode) { selected,error in
                source = nil; problem = error ?? ""
                if let selected = selected { files = selected }
            }.ignoresSafeArea()
        }
        .task(id:files?.folder) {
            guard let selected = files else { return }
            progress = "Đang xử lý video…"; defer { progress = "" }
            do {
                let video = try await selected.prepare()
                try Task.checkCancellation()
                upload = video; player = AVPlayer(url:video.movie)
                progress = ""
                await s.load("friends")
            } catch {
                if Task.isCancelled { return }
                files = nil; problem = (error as? MobileFailure)?.message ?? "Chưa xử lý được video. Hãy thử video khác."
            }
        }
        .confirmationDialog("Gửi video cho \(people.count) bạn đã chọn?",isPresented:$confirm,titleVisibility:.visible) {
            Button("Gửi video") { Task { await send() } }
            Button("Quay lại",role:.cancel) {}
        }
    }
    @ViewBuilder private var recipients: some View {
        TextField("Thêm chú thích…",text:$caption).fieldSkin().onChange(of:caption) { value in
            if value.unicodeScalars.count > 200 { caption = String(value.unicodeScalars.prefix(200)) }
        }
        TextField("Tìm bạn",text:$search).fieldSkin()
        LoadState(key:"friends")
        if s.completed.contains("friends") && s.friends.isEmpty { Text("Bạn cần có bạn bè để gửi video.").foregroundColor(.muted) }
        if !s.friends.isEmpty && s.friends.count <= 100 && search.clean.isEmpty {
            Button(people.count == s.friends.count ? "Bỏ chọn tất cả" : "Chọn tất cả (\(s.friends.count))") {
                people = people.count == s.friends.count ? [] : Set(s.friends.map(\.id))
            }.frame(minHeight:44)
        }
        ForEach(matches) { friend in
            let chosen = people.contains(friend.id)
            Button {
                if chosen { people.remove(friend.id) } else { people.insert(friend.id) }
            } label: {
                HStack {
                    PersonLine(person:friend)
                    Image(systemName:chosen ? "checkmark.circle.fill" : "circle").font(.title2).foregroundColor(chosen ? .gold:.muted)
                }
            }.disabled(!chosen && people.count >= 100).accessibilityAddTraits(chosen ? .isSelected : [])
        }
    }
    private func clearSelection() {
        player?.pause(); player = nil; upload = nil; files = nil
        problem = ""; people = []; search = ""; caption = ""
    }
    private func record() async {
        guard UIImagePickerController.isSourceTypeAvailable(.camera),
              UIImagePickerController.availableMediaTypes(for:.camera)?.contains(UTType.movie.identifier) == true else {
            problem = "Máy này chưa thể quay video. Hãy chọn từ thư viện."; return
        }
        for media: AVMediaType in [.video,.audio] {
            if AVCaptureDevice.authorizationStatus(for:media) == .notDetermined { _ = await AVCaptureDevice.requestAccess(for:media) }
            guard AVCaptureDevice.authorizationStatus(for:media) == .authorized else {
                problem = "Cho phép dùng camera và micrô trong Cài đặt để quay video."; return
            }
        }
        problem = ""; source = .camera
    }
    private func send() async {
        guard !busy, let video = upload, let workspace = files else { return }
        problem = ""
        defer { progress = ""; withExtendedLifetime(workspace) {} }
        do {
            try await s.sendVideo(video,caption:caption,recipients:people) { progress = $0 }
            dismiss()
        } catch {
            problem = (error as? MobileFailure)?.message ?? "Chưa nhận được xác nhận. Kiểm tra Locket trước khi gửi lại."
            if (error as? MobileFailure)?.expired == true { s.handle(error) }
        }
    }
}


// Recover interrupted exports on the next app launch. Only this app's
// explicitly named, private temporary copies are eligible for removal.
enum TemporaryMedia {
    static let videoPrefix = "QMST-Video-"
    static func prune(in root: URL = FileManager.default.temporaryDirectory, now: Date = Date()) {
        prune(in:root,before:now.addingTimeInterval(-86_400))
    }

    // Clear cached image responses before the next account can sign in. Active
    // exports and shares created this launch still own their normal cleanup.
    @discardableResult static func clearSession(launchedAt:Date, in root:URL = FileManager.default.temporaryDirectory,
                                                cache:URLCache = .shared) -> Task<Void,Never> {
        cache.removeAllCachedResponses()
        return Task.detached(priority:.utility) { prune(in:root,before:launchedAt) }
    }

    private static func prune(in root:URL, before cutoff:Date) {
        let fm = FileManager.default
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey]
        guard let entries = try? fm.contentsOfDirectory(at:root,includingPropertiesForKeys:Array(keys)) else { return }
        for file in entries {
            let name = file.lastPathComponent
            let isRecap = name.hasPrefix("QMST-Recap-") && file.pathExtension == "mp4"
            let prefix = isRecap ? "QMST-Recap-" : videoPrefix
            let suffix = isRecap ? 4 : 0
            guard name.hasPrefix(prefix), UUID(uuidString:String(name.dropFirst(prefix.count).dropLast(suffix))) != nil,
                  let info = try? file.resourceValues(forKeys:keys), info.isSymbolicLink == false,
                  let modified = info.contentModificationDate, modified < cutoff else { continue }
            if isRecap {
                guard info.isRegularFile == true else { continue }
            } else {
                guard info.isDirectory == true,
                      let files = try? fm.contentsOfDirectory(at:file,includingPropertiesForKeys:Array(keys)),
                      files.allSatisfy({ item in
                          guard let attrs = try? item.resourceValues(forKeys:keys), attrs.isRegularFile == true,
                                attrs.isSymbolicLink == false, let date = attrs.contentModificationDate,
                                date < cutoff else { return false }
                          return ["cover.jpg", "video.mp4"].contains(item.lastPathComponent) ||
                              item.deletingPathExtension().lastPathComponent == "source"
                      }) else { continue }
            }
            try? fm.removeItem(at:file)
        }
    }
}
