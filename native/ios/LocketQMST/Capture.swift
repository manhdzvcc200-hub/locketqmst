import SwiftUI
import AVFoundation
import PhotosUI
import ImageIO
import UniformTypeIdentifiers

private let cameraActivatedKey = "camera.activated"

func shouldOpenCamera() -> Bool {
    UserDefaults.standard.bool(forKey:cameraActivatedKey) && AVCaptureDevice.authorizationStatus(for:.video) == .authorized
}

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
    // Only the current session and its single outstanding shutter press may update the UI.
    private var generation = 0
    private var pending: (id:Int64, accept:(UIImage) -> Void)?
    @Published var active = false
    @Published var blocked = false
    @Published var busy = false
    @Published var message = ""
    @Published var torchAvailable = false
    @Published var flash = false
    @Published var canSwap = false
    func begin(request: Bool = true) {
        wantsCamera = true
        switch AVCaptureDevice.authorizationStatus(for:.video) {
        case .authorized: if !active && !busy { configure(flip:false) }
        case .notDetermined:
            if request { AVCaptureDevice.requestAccess(for:.video) { [weak self] allowed in DispatchQueue.main.async {
                guard let self = self, self.wantsCamera else { return }
                if allowed { self.begin(request:false) } else { self.denied() }
            } } }
        default: denied()
        }
    }
    private func denied() { stop(); blocked = true; message = "Cho phép truy cập camera trong Cài đặt hoặc chọn ảnh có sẵn." }
    func stop() {
        guard wantsCamera || busy || active else { return }
        generation += 1; pending = nil; wantsCamera = false; active = false; busy = false
        torchAvailable = false; canSwap = false
        worker.async { if self.session.isRunning { self.session.stopRunning() } }
    }
    func configure(flip: Bool) {
        guard wantsCamera, !busy else { return }
        generation += 1
        let request = generation
        busy = true; blocked = false; message = ""; flash = false
        worker.async { [self] in
            let next = flip ? !front : front
            func device(_ front: Bool) -> AVCaptureDevice? { AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:front ? .front:.back) }
            let old = session.inputs.first as? AVCaptureDeviceInput
            if old == nil || flip || !session.outputs.contains(output) {
                guard let camera = device(next) ?? device(!next), let input = try? AVCaptureDeviceInput(device:camera) else {
                    DispatchQueue.main.async {
                        guard self.generation == request else { return }
                        self.stop(); self.message = "Thiết bị chưa có camera khả dụng. Bạn vẫn có thể chọn ảnh."
                    }
                    return
                }
                session.beginConfiguration(); session.sessionPreset = .photo
                if let old = old { session.removeInput(old) }
                if session.canAddInput(input) { session.addInput(input); front = camera.position == .front }
                else if let old = old, session.canAddInput(old) { session.addInput(old) }
                if !session.outputs.contains(output), session.canAddOutput(output) { session.addOutput(output) }
                session.commitConfiguration()
            }
            if !session.isRunning { session.startRunning() }
            let running = session.isRunning && !session.isInterrupted && output.connection(with:.video)?.isEnabled == true
            let swap = device(!front) != nil, hasFlash = (session.inputs.first as? AVCaptureDeviceInput)?.device.hasFlash == true
            DispatchQueue.main.async {
                guard self.generation == request, self.wantsCamera else { return }
                guard running else { self.stop(); self.message = "Camera đang bận. Thử mở lại nhé."; return }
                self.busy = false; self.active = true
                self.canSwap = swap; self.torchAvailable = hasFlash
                if !shouldOpenCamera() { UserDefaults.standard.set(true,forKey:cameraActivatedKey) }
            }
        }
    }
    func shoot(orientation: UIInterfaceOrientation, accept: @escaping (UIImage) -> Void) {
        guard active, !busy, wantsCamera else { return }
        let settings = AVCapturePhotoSettings()
        let id = settings.uniqueID, useFlash = flash
        pending = (id,accept); busy = true; message = ""
        DispatchQueue.main.asyncAfter(deadline:.now() + 15) { [weak self] in
            guard let self = self, self.pending?.id == id else { return }
            self.stop(); self.message = "Máy ảnh chưa phản hồi. Hãy mở lại camera."
        }
        worker.async { [self] in
            guard session.isRunning, !session.isInterrupted, let connection = output.connection(with:.video), connection.isEnabled else {
                finish(id,nil,restart:true); return
            }
            if connection.isVideoOrientationSupported { connection.videoOrientation = AVCaptureVideoOrientation(rawValue:orientation.rawValue) ?? .portrait }
            if connection.isVideoMirroringSupported { connection.automaticallyAdjustsVideoMirroring = false; connection.isVideoMirrored = front }
            settings.photoQualityPrioritization = .speed
            if useFlash && output.supportedFlashModes.contains(.on) { settings.flashMode = .on }
            output.capturePhoto(with:settings,delegate:self)
        }
    }
    private func finish(_ id:Int64,_ image:UIImage?,restart:Bool = false) {
        DispatchQueue.main.async {
            guard let shot = self.pending, shot.id == id else { return }
            self.pending = nil; self.busy = false
            if let image = image { shot.accept(image) }
            else {
                if restart { self.stop() }
                self.message = "Chưa chụp được ảnh. Hãy thử lại."
            }
        }
    }
    func photoOutput(_ output: AVCapturePhotoOutput,didFinishProcessingPhoto photo: AVCapturePhoto,error: Error?) {
        let id = photo.resolvedSettings.uniqueID
        guard error == nil, let data = photo.fileDataRepresentation(), let source = CGImageSourceCreateWithData(data as CFData,nil),
              let decoded = ExportPhoto.preview(source) else { finish(id,nil); return }
        finish(id,decoded)
    }
    func photoOutput(_ output: AVCapturePhotoOutput,didFinishCaptureFor settings: AVCaptureResolvedPhotoSettings,error: Error?) {
        // Some interruptions finish capture without delivering a processing callback.
        if error != nil { finish(settings.uniqueID,nil) }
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
    // This app hosts SwiftUI in an AppDelegate window without a scene manifest.
    @State private var foreground = false
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var picker = false
    @State private var recipients = false
    @State private var discard = false
    @State private var tool:CameraTool?
    @State private var pendingFrame:LoadedFrame?
    @State private var confirmFrame = false
    @State private var videoPresented = false
    @State private var timerSeconds = 0
    @State private var counting = 0
    @State private var sequence = false
    @State private var pickerSession = 0
    private var mayPreview:Bool {
        foreground && s.tab == .camera && s.draft == nil && !picker && !videoPresented &&
            tool == nil && !discard && !confirmFrame && !recipients
    }
    private func cancelTimer() { counting = 0; sequence = false }
    private func captureNow() {
        guard mayPreview, UIApplication.shared.applicationState == .active, camera.active, !camera.busy else { cancelTimer(); return }
        UIImpactFeedbackGenerator(style:.medium).impactOccurred()
        let orientation = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first(where:{$0.activationState == .foregroundActive})?.interfaceOrientation ?? .portrait
        let session = s.sessionNumber
        camera.shoot(orientation:orientation) { image in
            guard mayPreview, UIApplication.shared.applicationState == .active, session == s.sessionNumber else { cancelTimer(); return }
            setDraft(image)
            if sequence && editor.booth && s.draft == nil && editor.frames.count < editor.requiredPhotos { counting = timerSeconds }
            else { cancelTimer() }
        }
    }
    private var timerButton: some View {
        RoundAction(symbol:"timer",label:timerSeconds == 0 ? "Hẹn giờ chụp":"Hẹn giờ \(timerSeconds) giây",color:timerSeconds == 0 ? .pageText:.gold) {
            timerSeconds = timerSeconds == 0 ? 3 : (timerSeconds == 3 ? 5 : 0)
        }.disabled(camera.busy || counting > 0)
    }
    private func chooseImage() { camera.stop(); pickerSession = s.sessionNumber; picker = true }
    private func openLibrary(_ item:CameraTool) { camera.stop(); tool = item }
    private func enableCamera() {
        guard mayPreview else { return }
        if camera.blocked, let url = URL(string:UIApplication.openSettingsURLString) { openURL(url) }
        else { camera.begin() }
    }
    private func resumeCamera() {
        guard mayPreview, UIApplication.shared.applicationState == .active else { return }
        camera.begin(request:false)
    }
    private func updateForeground() {
        foreground = UIApplication.shared.applicationState == .active
        if foreground { resumeCamera() }
        else { suspendCamera() }
    }
    private func suspendCamera() {
        foreground = false; cancelTimer(); camera.stop()
    }
    private func closeLibrary() {
        if let frame = pendingFrame {
            if !editor.frames.isEmpty { confirmFrame = true; return }
            editor.startBooth(frame); pendingFrame = nil
        }
        resumeCamera()
    }
    var body: some View {
        GeometryReader { g in
            ScrollView(showsIndicators:false) {
                VStack(spacing:10) {
                    HStack {
                        if s.draft != nil { RoundAction(symbol:"xmark",label:"Bỏ ảnh") { discard = true } }
                        else { RoundAction(symbol:"bolt" + (camera.flash ? ".fill":".slash"),label:camera.flash ? "Tắt đèn flash":"Bật đèn flash",color:camera.flash ? .gold:.pageText) { camera.flash.toggle() }.disabled(!camera.torchAvailable).opacity(camera.torchAvailable ? 1 : 0.38) }
                        Spacer(minLength:2)
                        Text(s.draft == nil ? (editor.booth ? "Tấm \(editor.frames.count+1) / \(editor.requiredPhotos)" : "Camera"):"Ảnh của bạn")
                            .font(.headline).lineLimit(1).minimumScaleFactor(0.7).dynamicTypeSize(...DynamicTypeSize.accessibility1)
                        Spacer(minLength:2)
                        if s.draft != nil { RoundAction(symbol:"rotate.right",label:"Xoay 90 độ") { editor.transform(mirror:false) }.disabled(editor.processing) }
                        else {
                            if s.isDemo { RoundAction(symbol:"photo.stack",label:"Dùng ảnh mẫu") {
                                if let image = UIImage(named:["highland","afterglow","mooncamp"][editor.frames.count%3]) { setDraft(image) }
                            }.disabled(camera.busy || counting > 0) }
                            timerButton
                        }
                    }
                    viewfinder(width:g.size.width).overlay {
                        if counting > 0 { Text(String(counting)).font(.largeTitle.bold()).foregroundColor(.white).padding(22).background(Color.black.opacity(0.58),in:Circle()) }
                    }
                    if s.draft != nil {
                        editorControls
                    } else {
                        HStack {
                            RoundAction(symbol:"photo.on.rectangle",label:"Chọn ảnh") { chooseImage() }.disabled(camera.busy || counting > 0)
                            Spacer()
                            Button {
                                if counting > 0 { cancelTimer() }
                                else if !camera.active { enableCamera() }
                                else if timerSeconds > 0 { sequence = editor.booth; counting = timerSeconds }
                                else { captureNow() }
                            } label: {
                                Circle().fill(counting > 0 ? Color.berry : (camera.active ? Color.white:Color.muted)).padding(7).frame(width:82,height:82).overlay(Circle().stroke(Color.gold,lineWidth:4))
                            }.accessibilityLabel(counting > 0 ? "Dừng đếm ngược" : (camera.active ? "Chụp ảnh":"Mở camera")).disabled(camera.busy)
                            Spacer(); RoundAction(symbol:"arrow.triangle.2.circlepath.camera",label:"Đổi camera") { camera.configure(flip:true) }.disabled(!camera.active || !camera.canSwap || camera.busy || counting > 0).opacity(camera.canSwap ? 1:0.4)
                        }.padding(.horizontal,24)
                        if !camera.message.isEmpty && camera.active { Text(camera.message).font(.footnote).foregroundColor(.warningText) }
                        if timerSeconds > 0 {
                            Text(counting > 0 ? "Chạm nút chụp để dừng" : (editor.booth ? "Tự chụp mỗi ô sau \(timerSeconds) giây":"Hẹn giờ \(timerSeconds) giây")).font(.footnote).foregroundColor(.muted)
                        }
                        boothControls.disabled(counting > 0)
                    }
                }.frame(maxWidth:textSize.isAccessibilitySize ? 500 : min(500,max(256,g.size.height-controlsHeight))).padding(.vertical,8).padding(.horizontal,16).frame(maxWidth:.infinity)
            }
        }.onAppear {
            updateForeground()
            if editor.original == nil, let img = s.draft { _ = editor.accept(img) }
            #if DEBUG && targetEnvironment(simulator)
            prepareSimulator()
            #endif
        }
        .task(id:counting) {
            guard counting > 0 else { return }
            do { try await Task.sleep(nanoseconds:1_000_000_000) } catch { return }
            guard !Task.isCancelled, counting > 0, camera.active, !videoPresented else { cancelTimer(); return }
            counting -= 1
            if counting == 0 { captureNow() }
        }
        .onDisappear(perform:suspendCamera)
        .onReceive(NotificationCenter.default.publisher(for:UIApplication.willResignActiveNotification)) { _ in suspendCamera() }
        .onReceive(NotificationCenter.default.publisher(for:UIApplication.didEnterBackgroundNotification)) { _ in suspendCamera() }
        .onReceive(NotificationCenter.default.publisher(for:UIApplication.didBecomeActiveNotification)) { _ in updateForeground() }
        .onChange(of:camera.message) { message in if !message.isEmpty { cancelTimer() } }
        .onChange(of:mayPreview) { visible in
            if visible { resumeCamera() }
            else { cancelTimer(); camera.stop() }
        }
        .sheet(isPresented:$picker,onDismiss:resumeCamera) {
            PhotoPicker { img in
                picker = false
                guard s.user != nil, s.tab == .camera, pickerSession == s.sessionNumber, tool == nil else { return }
                if let image = img { setDraft(image) } else { s.notice("Không mở được ảnh này.") }
            }
        }
        .sheet(item:$tool,onDismiss:closeLibrary) { item in
            CameraLibrarySheet(tool:item,editor:editor,chooseBooth:{ pendingFrame = $0 })
                .environmentObject(s)
        }
        .confirmationDialog("Đổi khung PTB?",isPresented:$confirmFrame,titleVisibility:.visible) {
            Button("Đổi khung",role:.destructive) {
                if let frame = pendingFrame { editor.startBooth(frame); s.clearDraft() }
            }
            Button("Giữ khung hiện tại",role:.cancel) {}
        } message: { Text("Các ô đã chụp sẽ được xóa để bắt đầu khung mới.") }
        .onChange(of:confirmFrame) { shown in if !shown { pendingFrame = nil; resumeCamera() } }
        .sheet(isPresented:$recipients) { Recipients().notices(s).environmentObject(s) }
        .confirmationDialog("Bỏ ảnh đang chỉnh?",isPresented:$discard,titleVisibility:.visible) {
            Button("Bỏ ảnh",role:.destructive) { editor.reset(); s.clearDraft() }; Button("Giữ lại",role:.cancel) {}
        }
    }
    #if DEBUG && targetEnvironment(simulator)
    private func prepareSimulator() {
        guard s.isDemo, let screen = ProcessInfo.processInfo.environment["QMST_SCREEN"] else { return }
        switch screen {
        case "recipients": recipients = true
        case "ptb": openLibrary(.booth)
        case "captions": openLibrary(.caption)
        case "frames": openLibrary(.frame)
        case "ptb-preview", "ptb-result":
            guard let frame = CameraAssets.frames.first(where:{ $0.slots.count == 3 }),
                  let data = Data(base64Encoded:frame.localArt), let art = FrameComposer.decode(data,edge:1080) else { return }
            editor.startBooth(LoadedFrame(item:frame,image:art))
            setDraft(UIImage(named:"highland")!); setDraft(UIImage(named:"afterglow")!)
            if screen == "ptb-result" {
                setDraft(UIImage(named:"mooncamp")!)
                s.draftPreset = CameraAssets.captions.first { $0.basic && $0.tool == "text" }; s.draftCaption = "Những ngày bên nhau 💛"
            }
        default: break
        }
    }
    #endif
    private var controlsHeight:CGFloat {
        if s.draft != nil { return 310 }
        return editor.booth ? (editor.frames.isEmpty ? 290:350) : (s.isDemo ? 225:272)
    }
    @ViewBuilder private func viewfinder(width:CGFloat) -> some View {
        if s.draft == nil && !camera.active && !camera.busy && (textSize.isAccessibilitySize || width < 350) {
            finder.fixedSize(horizontal:false,vertical:true).frame(maxWidth:.infinity)
                .background(Color.panel,in:RoundedRectangle(cornerRadius:34,style:.continuous))
        } else {
            Color.panel.aspectRatio(1,contentMode:.fit).overlay { finder }.clipShape(RoundedRectangle(cornerRadius:34,style:.continuous))
        }
    }
    @ViewBuilder private var editorControls:some View {
        PhotoLooks(editor:editor)
        HStack(spacing:8) {
            CameraOption(title:"Caption",symbol:"textformat",active:s.draftPreset != nil) { openLibrary(.caption) }
            CameraOption(title:"Khung ảnh",symbol:"photo.artframe",active:editor.selectedFrame != nil) { openLibrary(.frame) }
        }
        HStack {
            TextField("Thêm chú thích…",text:$s.draftCaption)
            Text("\(s.draftCaption.unicodeScalars.count)/200").font(.caption).foregroundColor(.muted)
        }.fieldSkin().onChange(of:s.draftCaption) { text in
            if text.unicodeScalars.count > 200 { s.draftCaption = String(text.unicodeScalars.prefix(200)) }
        }
        Button {
            guard let photo = editor.export() else { s.notice("Chưa xử lý được ảnh. Vui lòng thử lại."); return }
            s.draft = photo; s.usedFrame = editor.usesFrame; recipients = true
        } label: { Label("Chọn người nhận",systemImage:"paperplane.fill") }.buttonStyle(Press(primary:true)).disabled(editor.processing)
        if editor.completedBooth {
            Button("Chụp lại ô cuối") {
                editor.undoPhoto(); s.draft = nil; s.usedFrame = false; resumeCamera()
            }.frame(minHeight:44).disabled(editor.processing)
        }
    }
    @ViewBuilder private var boothControls: some View {
        if editor.booth && (!editor.frames.isEmpty || editor.boothPreview != nil) {
            HStack(spacing:8) {
                if let preview = editor.boothPreview {
                    Image(uiImage:preview).resizable().frame(width:68,height:68).clipShape(RoundedRectangle(cornerRadius:12))
                        .overlay(RoundedRectangle(cornerRadius:12).stroke(Color.edge))
                        .accessibilityLabel("Xem trước khung PTB")
                }
                ScrollView(.horizontal,showsIndicators:false) {
                    HStack(spacing:7) {
                        ForEach(Array(editor.frames.enumerated()),id:\.offset) { idx, photo in
                            Image(uiImage:photo).resizable().frame(width:44,height:44).clipShape(RoundedRectangle(cornerRadius:12))
                                .accessibilityLabel("Tấm \(idx+1)")
                        }
                    }
                }
                if !editor.frames.isEmpty {
                    RoundAction(symbol:"arrow.uturn.backward",label:"Bỏ tấm cuối") { editor.undoPhoto() }.disabled(camera.busy)
                }
            }
        }
        HStack(spacing:8) {
            CameraOption(title:editor.booth ? "Ảnh đơn":"Ghép 4 ảnh",symbol:editor.booth ? "camera":"square.grid.2x2") {
                if !editor.booth { editor.startBooth(nil) }
                else if !editor.frames.isEmpty { discard = true }
                else { editor.reset(); s.clearDraft() }
            }
            CameraOption(title:"Khung PTB",symbol:"rectangle.grid.2x2",active:true) { openLibrary(.booth) }
        }.disabled(camera.busy)
        if editor.booth {
            Text((editor.boothFrame?.item.name ?? "Lưới 2 × 2") + " · Chụp hoặc chọn ảnh cho từng ô.")
                .font(.footnote).foregroundColor(.muted).multilineTextAlignment(.center)
        }
        if !s.isDemo && !editor.booth {
            NativeVideoButton(camera:camera,presented:$videoPresented,resume:resumeCamera)
        }
    }
    func setDraft(_ image: UIImage) {
        guard s.draft == nil else { return }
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
                Button(camera.blocked ? "Mở Cài đặt":"Bật camera",action:enableCamera)
                    .buttonStyle(Press(primary:true)).frame(maxWidth:textSize.isAccessibilitySize ? .infinity : 206)
                Button("Chọn từ thư viện") { chooseImage() }.font(.subheadline.bold()).frame(minHeight:44)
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
