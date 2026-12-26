import SwiftUI
import AVFoundation
import PhotosUI
import ImageIO
import UniformTypeIdentifiers

// All images are decoded down to display size before editing. Re-rendering the
// oriented pixels removes embedded GPS / camera metadata before a publish.
enum ExportPhoto {
    static func preview(_ src: CGImageSource) -> UIImage? {
        let options: [CFString:Any] = [kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true, kCGImageSourceThumbnailMaxPixelSize:2048,
            kCGImageSourceShouldCacheImmediately:true]
        guard let pixels = CGImageSourceCreateThumbnailAtIndex(src,0,options as CFDictionary) else { return nil }
        return UIImage(cgImage:pixels)
    }
    static func square(_ image: UIImage, size: CGFloat, flip: Bool = false, turn: Bool = false) -> UIImage {
        let renderer = UIGraphicsImageRendererFormat(); renderer.scale = 1; renderer.opaque = true
        let scale = size / max(1,min(image.size.width,image.size.height))
        let w = image.size.width * scale, h = image.size.height * scale
        return UIGraphicsImageRenderer(size:CGSize(width:size,height:size),format:renderer).image { context in
            context.cgContext.translateBy(x:size/2,y:size/2)
            if flip { context.cgContext.scaleBy(x:-1,y:1) }
            if turn { context.cgContext.rotate(by:.pi/2) }
            image.draw(in:CGRect(x:-w/2,y:-h/2,width:w,height:h))
        }
    }
    static func jpeg(_ image: UIImage) throws -> String {
        for size: CGFloat in [1080,900,720,540] {
            let out = square(image,size:size)
            for quality: CGFloat in [0.91,0.82,0.7,0.57] {
                if let bytes = out.jpegData(compressionQuality:quality), bytes.count < 300000 {
                    return "data:image/jpeg;base64," + bytes.base64EncodedString()
                }
            }
        }
        throw MobileFailure("Ảnh chưa thể thu nhỏ. Hãy chọn ảnh khác.")
    }
}
struct PhotoPicker: UIViewControllerRepresentable {
    let onPick: (UIImage?) -> Void
    func makeCoordinator() -> Delegate { Delegate(onPick) }
    func makeUIViewController(context: Context) -> PHPickerViewController {
        var configuration = PHPickerConfiguration(); configuration.filter = .images; configuration.selectionLimit = 1
        let vc = PHPickerViewController(configuration:configuration); vc.delegate = context.coordinator; return vc
    }
    func updateUIViewController(_ vc: PHPickerViewController, context: Context) {}
    final class Delegate: NSObject, PHPickerViewControllerDelegate {
        let onPick: (UIImage?) -> Void
        init(_ handler: @escaping (UIImage?) -> Void) { onPick = handler }
        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            picker.dismiss(animated:true)
            guard let item = results.first?.itemProvider else { return }
            item.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { [onPick] url,_ in
                let result = url.flatMap { CGImageSourceCreateWithURL($0 as CFURL,nil) }.flatMap(ExportPhoto.preview)
                DispatchQueue.main.async { onPick(result) }
            }
        }
    }
}
final class CaptureEngine: NSObject, ObservableObject, AVCapturePhotoCaptureDelegate {
    let session = AVCaptureSession()
    private let worker = DispatchQueue(label:"app.locketqmst.capture",qos:.userInitiated)
    private let output = AVCapturePhotoOutput()
    private var front = false, wantsCamera = false
    @Published var active = false
    @Published var blocked = false
    @Published var busy = false
    @Published var message = ""
    @Published var photo: UIImage?
    @Published var torchAvailable = false
    @Published var flash = false
    @Published var canSwap = false
    func begin(request: Bool = true) {
        wantsCamera = true
        switch AVCaptureDevice.authorizationStatus(for:.video) {
        case .authorized: configure(flip:false)
        case .notDetermined:
            if request { AVCaptureDevice.requestAccess(for:.video) { [weak self] allowed in DispatchQueue.main.async {
                guard let self = self, self.wantsCamera else { return }
                if allowed { self.configure(flip:false) } else { self.denied() }
            } } }
        default: denied()
        }
    }
    private func denied() { blocked = true; message = "Cho phép truy cập camera trong Cài đặt hoặc chọn ảnh có sẵn." }
    func stop() {
        wantsCamera = false; active = false
        worker.async { if self.session.isRunning { self.session.stopRunning() } }
    }
    func configure(flip: Bool) {
        guard !busy else { return }; busy = true; blocked = false; message = ""; flash = false
        worker.async { [self] in
            let next = flip ? !front : front
            func device(_ front: Bool) -> AVCaptureDevice? { AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:front ? .front:.back) }
            guard let camera = device(next) ?? device(!next), let input = try? AVCaptureDeviceInput(device:camera) else {
                DispatchQueue.main.async { self.busy = false; self.message = "Thiết bị chưa có camera khả dụng. Bạn vẫn có thể chọn ảnh." }; return
            }
            session.beginConfiguration(); session.sessionPreset = .photo
            let old = session.inputs.first
            if let old = old { session.removeInput(old) }
            if session.canAddInput(input) { session.addInput(input); front = camera.position == .front }
            else if let old = old, session.canAddInput(old) { session.addInput(old) }
            if !session.outputs.contains(output), session.canAddOutput(output) { session.addOutput(output) }
            session.commitConfiguration()
            if !session.isRunning { session.startRunning() }
            let running = session.isRunning && output.connection(with:.video) != nil
            let swap = device(!front) != nil, hasFlash = camera.hasFlash
            DispatchQueue.main.async {
                self.busy = false; self.active = running && self.wantsCamera
                self.canSwap = swap; self.torchAvailable = hasFlash
                if !running { self.message = "Camera đang bận. Thử mở lại nhé." }
            }
        }
    }
    func shoot(orientation: UIInterfaceOrientation) {
        guard active, !busy else { return }; busy = true
        let useFlash = flash
        worker.async { [self] in
            guard session.isRunning, let connection = output.connection(with:.video) else { failed(); return }
            if connection.isVideoOrientationSupported { connection.videoOrientation = AVCaptureVideoOrientation(rawValue:orientation.rawValue) ?? .portrait }
            if connection.isVideoMirroringSupported { connection.automaticallyAdjustsVideoMirroring = false; connection.isVideoMirrored = front }
            let settings = AVCapturePhotoSettings()
            if useFlash && output.supportedFlashModes.contains(.on) { settings.flashMode = .on }
            output.capturePhoto(with:settings,delegate:self)
        }
    }
    private func failed() { DispatchQueue.main.async { self.busy = false; self.message = "Chưa chụp được ảnh. Hãy thử lại." } }
    func photoOutput(_ output: AVCapturePhotoOutput,didFinishProcessingPhoto photo: AVCapturePhoto,error: Error?) {
        guard let data = photo.fileDataRepresentation(), let source = CGImageSourceCreateWithData(data as CFData,nil),
              let decoded = ExportPhoto.preview(source) else { failed(); return }
        DispatchQueue.main.async { self.busy = false; if self.wantsCamera { self.photo = decoded } }
    }
}
private final class LiveCameraLayer: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    override func layoutSubviews() {
        super.layoutSubviews()
        if let direction = window?.windowScene?.interfaceOrientation,
           let orientation = AVCaptureVideoOrientation(rawValue:direction.rawValue), preview.connection?.isVideoOrientationSupported == true {
            preview.connection?.videoOrientation = orientation
        }
    }
}
private struct LiveCamera: UIViewRepresentable {
    let session: AVCaptureSession
    func makeUIView(context: Context) -> LiveCameraLayer {
        let view = LiveCameraLayer(); view.preview.videoGravity = .resizeAspectFill; view.preview.session = session; return view
    }
    func updateUIView(_ uiView: LiveCameraLayer,context: Context) { uiView.setNeedsLayout() }
}
struct CaptureScreen: View {
    @ObservedObject var editor: PhotoEditor
    @EnvironmentObject var s: MobileStore
    @StateObject private var camera = CaptureEngine()
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var picker = false
    @State private var recipients = false
    @State private var discard = false
    var body: some View {
        GeometryReader { g in
            ScrollView(showsIndicators:false) {
                VStack(spacing:18) {
                    HStack {
                        if s.draft != nil { RoundAction(symbol:"xmark",label:"Bỏ ảnh") { discard = true } }
                        else { RoundAction(symbol:"bolt" + (camera.flash ? ".fill":".slash"),label:camera.flash ? "Tắt đèn flash":"Bật đèn flash",color:camera.flash ? .gold:.pageText) { camera.flash.toggle() }.disabled(!camera.torchAvailable).opacity(camera.torchAvailable ? 1 : 0.38) }
                        Spacer(minLength:2)
                        Text(s.draft == nil ? (editor.booth ? "Tấm \(editor.frames.count+1) / 4" : "Camera"):"Ảnh của bạn")
                            .font(.headline).lineLimit(1).minimumScaleFactor(0.7).dynamicTypeSize(...DynamicTypeSize.accessibility1)
                        Spacer(minLength:2)
                        if s.draft != nil { RoundAction(symbol:"rotate.right",label:"Xoay 90 độ") { editor.transform(mirror:false) }.disabled(editor.processing) }
                        else if !s.isDemo { RoundAction(symbol:"wand.and.stars",label:"Studio mở rộng") { camera.stop(); s.studio = StudioRoute(id:"camera") } }
                        else { RoundAction(symbol:"photo.stack",label:"Dùng ảnh mẫu") {
                            if let image = UIImage(named:editor.frames.count.isMultiple(of:2) ? "highland":"afterglow") { setDraft(image) }
                        }.disabled(camera.busy) }
                    }
                    if s.draft == nil && !camera.active && !camera.busy && (textSize.isAccessibilitySize || g.size.width < 350) {
                        finder.fixedSize(horizontal:false,vertical:true).frame(maxWidth:.infinity)
                            .background(Color.panel,in:RoundedRectangle(cornerRadius:34,style:.continuous))
                    } else {
                        Color.panel.aspectRatio(1,contentMode:.fit).overlay { finder }.clipShape(RoundedRectangle(cornerRadius:34,style:.continuous))
                    }
                    if s.draft != nil {
                        PhotoLooks(editor:editor)
                        HStack {
                            TextField("Thêm chú thích…",text:$s.draftCaption)
                            Text("\(s.draftCaption.unicodeScalars.count)/200").font(.caption).foregroundColor(.muted)
                        }.fieldSkin().onChange(of:s.draftCaption) { text in if text.unicodeScalars.count > 200 { s.draftCaption = String(text.unicodeScalars.prefix(200)) } }
                        Button { s.draft = editor.export() ?? s.draft; recipients = true } label: { Label("Chọn người nhận",systemImage:"paperplane.fill") }.buttonStyle(Press(primary:true)).disabled(editor.processing)
                    } else {
                        HStack {
                            RoundAction(symbol:"photo.on.rectangle",label:"Chọn ảnh") { camera.stop(); picker = true }.disabled(camera.busy)
                            Spacer()
                            Button {
                                if camera.active {
                                    UIImpactFeedbackGenerator(style:.medium).impactOccurred()
                                    let orientation = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first(where:{$0.activationState == .foregroundActive})?.interfaceOrientation ?? .portrait
                                    camera.shoot(orientation:orientation)
                                } else { camera.begin() }
                            } label: {
                                Circle().fill(camera.active ? Color.white:Color.muted).padding(7).frame(width:82,height:82).overlay(Circle().stroke(Color.gold,lineWidth:4))
                            }.accessibilityLabel(camera.active ? "Chụp ảnh":"Mở camera").disabled(camera.busy)
                            Spacer(); RoundAction(symbol:"arrow.triangle.2.circlepath.camera",label:"Đổi camera") { camera.configure(flip:true) }.disabled(!camera.active || !camera.canSwap || camera.busy).opacity(camera.canSwap ? 1:0.4)
                        }.padding(.horizontal,24)
                        if !camera.message.isEmpty && camera.active { Text(camera.message).font(.footnote).foregroundColor(.warningText) }
                        boothControls
                    }
                }.frame(maxWidth:textSize.isAccessibilitySize ? 500 : min(500,max(255,g.size.height-210))).padding(.vertical,14).padding(.horizontal,16).frame(maxWidth:.infinity)
            }
        }.onAppear {
            if s.draft == nil { camera.begin(request:false) }
            else if editor.original == nil, let img = s.draft { _ = editor.accept(img) }
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.environment["QMST_SCREEN"] == "recipients" { recipients = true }
            #endif
        }
        .onDisappear { camera.stop() }
        .onChange(of:phase) { state in
            if state == .active && s.draft == nil && !picker && s.studio == nil { camera.begin(request:false) }
            else if state == .background { camera.stop() }
        }.onChange(of:s.studio?.id) { id in if id == nil && s.draft == nil { camera.begin(request:false) } }
        .onReceive(camera.$photo) { img in if let img = img { setDraft(img); camera.photo = nil } }
        .sheet(isPresented:$picker,onDismiss:{ if s.draft == nil { camera.begin(request:false) } }) {
            PhotoPicker { img in
                picker = false
                guard s.user != nil, s.tab == .camera else { return }
                if let image = img { setDraft(image) } else { s.notice("Không mở được ảnh này.") }
            }
        }
        .sheet(isPresented:$recipients) { Recipients().notices(s).environmentObject(s) }
        .confirmationDialog("Bỏ ảnh đang chỉnh?",isPresented:$discard,titleVisibility:.visible) {
            Button("Bỏ ảnh",role:.destructive) { editor.reset(); s.clearDraft(); camera.begin(request:false) }; Button("Giữ lại",role:.cancel) {}
        }
    }
    @ViewBuilder private var boothControls: some View {
        if editor.booth && !editor.frames.isEmpty {
            HStack(spacing:8) {
                ForEach(editor.frames.indices,id:\.self) { idx in
                    Image(uiImage:editor.frames[idx]).resizable().frame(width:48,height:48).clipShape(RoundedRectangle(cornerRadius:12))
                }
                Spacer(); RoundAction(symbol:"arrow.uturn.backward",label:"Bỏ tấm cuối") { if !editor.frames.isEmpty { editor.frames.removeLast() } }
            }
        }
        HStack(spacing:20) {
            Button { if editor.booth && !editor.frames.isEmpty { discard = true } else { editor.booth.toggle() } } label: {
                Label(editor.booth ? "Ảnh đơn":"Ghép 4 ảnh",systemImage:editor.booth ? "camera":"square.grid.2x2")
            }.disabled(camera.busy)
            if !s.isDemo { Button("Video & Studio") { camera.stop(); s.studio = StudioRoute(id:"camera") } }
        }.frame(minHeight:44).font(.subheadline.bold())
    }
    func setDraft(_ image: UIImage) {
        if let photo = editor.accept(image) { camera.stop(); s.draft = photo }
        else { UIImpactFeedbackGenerator(style:.soft).impactOccurred() }
    }
    @ViewBuilder var finder: some View {
        if let image = s.draft { CropPhoto(editor:editor,fallback:image) }
        else if camera.active { LiveCamera(session:camera.session).accessibilityLabel("Hình ảnh từ camera") }
        else if camera.busy { ProgressView().tint(.gold) }
        else {
            VStack(spacing:12) {
                Image(systemName:"camera.fill").font(.system(size:38)).foregroundColor(.gold).accessibilityHidden(true)
                Text(camera.message.nonempty ?? "Ảnh chỉ được gửi khi bạn chọn người nhận và nhấn gửi.").font(.subheadline).foregroundColor(.muted).multilineTextAlignment(.center)
                Button(camera.blocked ? "Mở Cài đặt":"Bật camera") {
                    if camera.blocked, let url = URL(string:UIApplication.openSettingsURLString) { openURL(url) } else { camera.begin() }
                }.buttonStyle(Press(primary:true)).frame(maxWidth:textSize.isAccessibilitySize ? .infinity : 206)
                Button("Chọn từ thư viện") { camera.stop(); picker = true }.font(.subheadline.bold()).frame(minHeight:44)
            }.dynamicTypeSize(...DynamicTypeSize.accessibility1).padding(20)
        }
    }
}
struct Recipients: View {
    @EnvironmentObject var s: MobileStore
    @Environment(\.dismiss) var dismiss
    @State private var search = ""
    @State private var problem = ""
    private var people: [Person] { s.friends.filter { search.clean.isEmpty || $0.name.localizedStandardContains(search) || $0.username.localizedStandardContains(search) } }
    var body: some View {
        NavigationView {
            VStack(spacing:12) {
                TextField("Tìm bạn",text:$search).fieldSkin().padding(.horizontal,18)
                ScrollView(showsIndicators:false) {
                    LazyVStack(spacing:14) {
                        LoadState(key:"friends")
                        if s.friends.isEmpty && s.completed.contains("friends") { Text("Bạn cần có bạn bè để gửi ảnh.").foregroundColor(.muted) }
                        if !s.friends.isEmpty && search.clean.isEmpty {
                            Button(s.draftPeople.count == s.friends.count ? "Bỏ chọn tất cả":"Chọn tất cả (\(s.friends.count))") {
                                s.draftPeople = s.draftPeople.count == s.friends.count ? [] : Set(s.friends.map(\.id))
                            }.frame(minHeight:44)
                        }
                        ForEach(people) { p in
                            let chosen = s.draftPeople.contains(p.id)
                            Button { if chosen { s.draftPeople.remove(p.id) } else { s.draftPeople.insert(p.id) } } label: {
                                HStack { PersonLine(person:p); Image(systemName:chosen ? "checkmark.circle.fill":"circle").font(.title2).foregroundColor(chosen ? .gold:.muted) }
                            }.accessibilityAddTraits(chosen ? .isSelected : [])
                        }
                        if !s.isDemo && s.gold {
                            Toggle("Hẹn giờ đăng",isOn:Binding(get:{ s.draftDate != nil },set:{ s.draftDate = $0 ? Date().addingTimeInterval(600) : nil })).padding(.top,8)
                            if let date = s.draftDate { DatePicker("Lúc",selection:Binding(get:{ s.draftDate ?? date },set:{ s.draftDate = $0 }),in:Date()...Date().addingTimeInterval(604800)).environment(\.locale,Locale(identifier:"vi_VN")) }
                        }
                    }.padding(.horizontal,18)
                }
                if !problem.isEmpty { Text(problem).foregroundColor(.warningText).font(.footnote).padding(.horizontal) }
                if s.isDemo { Text("Ảnh thử chỉ ở trên máy và mất khi thoát bản thử.").font(.footnote).foregroundColor(.muted).multilineTextAlignment(.center).padding(.horizontal) }
                Button { Task {
                    do { try await s.sendPhoto(); dismiss() } catch { problem = error.localizedDescription; if (error as? MobileFailure)?.expired == true { s.handle(error) } }
                } } label: {
                    if s.writing { ProgressView().tint(.onGold) } else { Text(s.isDemo ? "Thêm vào bản thử" : (s.draftDate == nil ? "Gửi cho \(s.draftPeople.count) bạn":"Đặt lịch cho \(s.draftPeople.count) bạn")) }
                }.buttonStyle(Press(primary:true)).disabled(s.draftPeople.isEmpty).opacity(s.draftPeople.isEmpty ? 0.46:1).padding(.horizontal,18).padding(.bottom,8)
            }.disabled(s.writing).navigationTitle("Gửi đến").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement:.cancellationAction) { Button("Quay lại") { dismiss() }.disabled(s.writing) } }
        }.navigationViewStyle(.stack).tint(.gold).interactiveDismissDisabled(s.writing).task { await s.load("friends") }
    }
}
