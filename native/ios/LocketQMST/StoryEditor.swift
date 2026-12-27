import SwiftUI
import ImageIO
import UIKit

private struct StoryPhoto: Identifiable, Equatable {
    let id: String
    let url: URL?
    let local: UIImage?
    let label: String
}

// Per-editor, memory-only cache. No account cookies or share destination are
// needed to read the photo URLs already provided by the owner's history.
private actor StoryMedia {
    private let cache = NSCache<NSURL, NSData>()
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 35
        return URLSession(configuration: config)
    }()

    init() { cache.totalCostLimit = 12 * 1024 * 1024 }

    private static func fetch(_ url: URL, using session: URLSession) async throws -> Data {
        let limit = 16 * 1024 * 1024
        let (bytes, response) = try await session.bytes(from: url)
        defer { bytes.task.cancel() }
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              response.url?.scheme == "https", response.expectedContentLength <= Int64(limit) else {
            throw URLError(.badServerResponse)
        }
        var data = Data()
        for try await byte in bytes {
            if data.count % 16384 == 0 { try Task.checkCancellation() }
            guard data.count < limit else { throw URLError(.dataLengthExceedsMaximum) }
            data.append(byte)
        }
        return data
    }

    func image(_ photo: StoryPhoto, edge: Int) async throws -> UIImage {
        try Task.checkCancellation()
        if let local = photo.local {
            // Demo assets and the camera's local exports are already bounded.
            return local
        }
        guard let url = photo.url else { throw URLError(.badURL) }
        let data: Data
        if let value = cache.object(forKey: url as NSURL) { data = value as Data }
        else { data = try await Self.fetch(url, using: session) }
        try Task.checkCancellation()
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways:true,
                                       kCGImageSourceCreateThumbnailWithTransform:true,
                                       kCGImageSourceThumbnailMaxPixelSize:edge,
                                       kCGImageSourceShouldCacheImmediately:true]
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache:false] as CFDictionary),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            throw URLError(.cannotDecodeContentData)
        }
        cache.setObject(data as NSData, forKey:url as NSURL, cost:data.count)
        return UIImage(cgImage:image)
    }

    func render(_ images: [UIImage], title: String, theme: StoryTheme) throws -> UIImage {
        try Task.checkCancellation()
        return autoreleasepool { StoryRenderer.render(images:images, title:title, theme:theme) }
    }
}

private struct StoryThumbnail: View {
    let photo: StoryPhoto
    let media: StoryMedia
    let position: Int?
    let selectedImage: UIImage?
    let selectionFailed: Bool
    @State private var thumbnail: UIImage?
    @State private var failed = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius:16,style:.continuous)
        Color.panel.frame(width:72,height:72).overlay {
            if let image = selectedImage ?? thumbnail { Image(uiImage:image).resizable().scaledToFill() }
            else if selectionFailed || failed { Image(systemName:"exclamationmark.triangle").foregroundColor(.warningText) }
            else { ProgressView().tint(.gold) }
        }.clipShape(shape)
            .overlay(shape.strokeBorder(position == nil ? Color.edge : .gold, lineWidth:position == nil ? 1 : 3))
            .overlay(alignment:.topTrailing) {
                if let number = position {
                    Text("\(number)").font(.system(size:13,weight:.black,design:.rounded)).foregroundColor(.onGold)
                        .frame(width:23,height:23).background(Color.sunFill,in:Circle()).padding(4)
                }
            }
            .task(id:position != nil) {
                guard position == nil, thumbnail == nil else { return }
                failed = false
                do {
                    let image = try await media.image(photo, edge:216)
                    if !Task.isCancelled { thumbnail = image }
                } catch { if !Task.isCancelled { failed = true } }
            }
    }
}

@MainActor struct StoryEditor: View {
    struct Owner: Identifiable { let id: String; let session: Int; var recap = false }
    private struct Request: Equatable { let photos: [StoryPhoto]; let attempt: Int }
    private struct Frame { let photo: StoryPhoto; let image: UIImage }
    private struct Draft: Equatable { let photos: [StoryPhoto]; let title: String; let theme: StoryTheme }
    private struct Preview: Identifiable { let id = UUID(); let draft: Draft; let image: UIImage; var video: URL? }

    let owner: Owner
    @EnvironmentObject private var s: MobileStore
    @Environment(\.dismiss) private var dismiss
    @FocusState private var typing: Bool
    @State private var media = StoryMedia()
    @State private var chosen = [String]()
    @State private var choseDefault = false
    @State private var frames = [Frame]()
    @State private var attempt = 0
    @State private var failedID: String?
    @State private var theme = StoryTheme.sun
    @State private var title = ""
    @State private var preview: Preview?
    @State private var share: Preview?
    @State private var exporting: Task<Void,Never>?
    @State private var exportError = false

    private var active: Bool {
        !owner.id.isEmpty && s.user?.id == owner.id && s.sessionNumber == owner.session && !s.signingOut
            && (!owner.recap || s.isDemo || s.profileAccess.valid())
    }

    private var available: [StoryPhoto] {
        guard active else { return [] }
        return s.history.items.compactMap { moment in
            guard moment.userId == owner.id, !moment.id.isEmpty, moment.video.isEmpty else { return nil }
            let local = s.isDemo ? s.faces[moment.id] ?? moment.local.flatMap { UIImage(named:$0) } : nil
            let url = s.isDemo ? nil : moment.image.https
            guard local != nil || url != nil else { return nil }
            let label = moment.caption.nonempty ?? "Ảnh của bạn " + String(moment.date.prefix(10))
            return StoryPhoto(id:moment.id, url:url, local:local, label:label)
        }
    }

    var body: some View {
        let photos = available
        let picked = chosen.compactMap { id in photos.first { $0.id == id } }
        let draft = Draft(photos:picked, title:title.clean, theme:theme)
        let ready = !picked.isEmpty && frames.map(\.photo) == picked
        let current = ready && preview?.draft == draft ? preview : nil
        VStack(spacing:0) {
            HStack {
                (Text(owner.recap ? "Recap " : "Story ") + Text("QMST").foregroundColor(.gold))
                    .font(.system(.title2,design:.rounded).weight(.black)).accessibilityAddTraits(.isHeader)
                Spacer()
                RoundAction(symbol:"xmark",label:owner.recap ? "Đóng Recap" : "Đóng Story QMST") { exporting?.cancel(); dismiss() }
            }.padding(.horizontal,18).padding(.vertical,6)
            GeometryReader { geometry in
                ScrollView(showsIndicators:false) {
                    VStack(alignment:.leading,spacing:16) {
                        canvas(draft).frame(height:min(440,max(230,geometry.size.height * 0.48)))
                        themes
                        photoPicker(photos)
                        titleField
                    }.padding(.horizontal,18).padding(.vertical,12)
                }
            }.disabled(exporting != nil)
            shareButton(current)
        }.frame(maxWidth:580).frame(maxWidth:.infinity)
            .background(Color.ink.ignoresSafeArea()).foregroundColor(.pageText).tint(.gold)
            .sheet(item:$share) { result in
                if active {
                    if let file = result.video {
                        ShareRecap(file:file).onDisappear { try? FileManager.default.removeItem(at:file) }
                    } else { SharePhoto(image:result.image) }
                }
            }
            .onDisappear { exporting?.cancel() }
            .onAppear { reconcile(photos) }
            .onChange(of:photos,perform:reconcile)
            .onChange(of:active) { valid in if !valid { exporting?.cancel(); share = nil; dismiss() } }
            .task { if active { await s.load("history") } }
            .task(id:Request(photos:picked, attempt:attempt)) { await prepare(picked) }
            .task(id:ready ? draft : nil) { exportError = false; if ready { await compose(draft) } }
    }

    private func shareButton(_ current:Preview?) -> some View {
        VStack(spacing:4) {
            if exportError { Text("Chưa tạo được video. Hãy thử lại.").font(.footnote).foregroundColor(.warningText) }
            Button {
                typing = false
                guard active, let result = current, exporting == nil else { return }
                if !owner.recap { share = result; return }
                let images = frames.map(\.image)
                exportError = false
                exporting = Task { @MainActor in
                    defer { exporting = nil }
                    do {
                        let draft = result.draft
                        let file = try await RecapVideo.make(images:images,title:draft.title,theme:draft.theme)
                        guard !Task.isCancelled, active, chosen == draft.photos.map(\.id), draft.photos.allSatisfy(available.contains) else {
                            try? FileManager.default.removeItem(at:file)
                            return
                        }
                        share = Preview(draft:draft,image:result.image,video:file)
                    } catch { if !Task.isCancelled { exportError = true } }
                }
            } label: {
                if exporting != nil { ProgressView("Đang tạo video…").tint(.onGold) }
                else { Label(owner.recap ? "Chia sẻ video" : "Chia sẻ ảnh",systemImage:"square.and.arrow.up") }
            }.buttonStyle(Press(primary:true)).disabled(current == nil || exporting != nil).opacity(current == nil ? 0.45 : 1)
        }.padding(.horizontal,18).padding(.vertical,10)
    }

    private func reconcile(_ photos: [StoryPhoto]) {
        chosen.removeAll { id in !photos.contains { $0.id == id } }
        if !choseDefault, let first = photos.first {
            chosen = owner.recap ? photos.prefix(4).map(\.id) : [first.id]
            choseDefault = true
        }
        if let result = share, !result.draft.photos.allSatisfy(photos.contains) { share = nil }
    }

    private func toggle(_ photo: StoryPhoto) {
        typing = false
        if let index = chosen.firstIndex(of:photo.id) { chosen.remove(at:index) }
        else if chosen.count < 4 { chosen.append(photo.id) }
    }

    // Retain only the selected originals. Changing text or palette never restarts this task.
    private func prepare(_ photos: [StoryPhoto]) async {
        guard active, !Task.isCancelled else { return }
        failedID = nil
        if preview?.draft.photos != photos { preview = nil }
        frames.removeAll { !photos.contains($0.photo) }
        for photo in photos where !frames.contains(where:{ $0.photo == photo }) {
            do {
                let image = try await media.image(photo, edge:1440)
                guard !Task.isCancelled, active, chosen.contains(photo.id) else { return }
                frames.append(Frame(photo:photo, image:image))
            } catch {
                if !Task.isCancelled, active { failedID = photo.id }
                return
            }
        }
        frames = photos.compactMap { photo in frames.first { $0.photo == photo } }
    }

    private func compose(_ draft: Draft) async {
        do {
            try await Task.sleep(nanoseconds:120_000_000)
            guard active, frames.map(\.photo) == draft.photos else { return }
            let sources = frames.map(\.image)
            var index = 0
            repeat {
                let image = try await media.render(owner.recap ? [sources[index]] : sources, title:draft.title, theme:draft.theme)
                guard !Task.isCancelled, active, title.clean == draft.title, theme == draft.theme,
                      chosen == draft.photos.map(\.id) else { return }
                preview = Preview(draft:draft, image:image)
                guard owner.recap && sources.count > 1 else { return }
                index = (index + 1) % sources.count
                try await Task.sleep(nanoseconds:UInt64(RecapVideo.secondsPerPhoto)*1_000_000_000)
            } while !Task.isCancelled
        } catch { /* SwiftUI cancels obsolete drafts after each edit. */ }
    }

    private func canvas(_ draft: Draft) -> some View {
        ZStack {
            RadialGradient(colors:[accent(draft.theme).opacity(0.18),.clear],center:.center,startRadius:0,endRadius:200)
            if let result = preview, result.draft.photos == draft.photos {
                Image(uiImage:result.image).resizable().scaledToFit()
                    .shadow(color:.black.opacity(0.35),radius:10,y:6)
                    .accessibilityLabel(Text("\(owner.recap ? "Recap" : "Story"), \(result.draft.photos.count) ảnh, \(result.draft.title.nonempty ?? "Ngày của mình"), màu \(result.draft.theme.title)"))
            } else if let id = failedID, let index = chosen.firstIndex(of:id) {
                VStack(spacing:12) {
                    Image(systemName:"photo").font(.largeTitle).foregroundColor(.muted)
                    Text("Chưa tải được ảnh số \(index + 1).").font(.headline)
                    HStack(spacing:20) {
                        Button("Thử lại") { attempt += 1 }
                        Button("Bỏ ảnh này") { chosen.removeAll { $0 == id } }
                    }.frame(minHeight:44).foregroundColor(.gold)
                }
            } else if draft.photos.isEmpty && !s.loading.contains("history") {
                let empty = available.isEmpty
                EmptyPanel(icon:"photo.on.rectangle.angled",title:empty ? "Chưa có ảnh phù hợp" : "Chọn ảnh",
                           detail:empty ? "Chỉ ảnh bạn đã đăng mới xuất hiện ở đây." : "Chạm vào 1 đến 4 ảnh bên dưới.")
            } else {
                ProgressView("Đang tạo bản xem trước…").tint(.gold).foregroundColor(.muted).font(.subheadline)
            }
        }.frame(maxWidth:.infinity).onTapGesture { typing = false }
    }

    private func accent(_ option: StoryTheme) -> Color {
        switch option {
        case .sun: return .sunFill
        case .night: return Color(red:0.60,green:0.68,blue:1)
        case .rose: return Color(red:1,green:0.62,blue:0.76)
        }
    }

    private var themes: some View {
        HStack(spacing:8) {
            ForEach(StoryTheme.allCases,id:\.rawValue) { option in
                let selected = option == theme
                let tint = accent(option)
                Button { theme = option; typing = false } label: {
                    HStack(spacing:7) {
                        Circle().fill(tint).frame(width:20,height:20).overlay {
                            if selected { Image(systemName:"checkmark").font(.system(size:11,weight:.black)).foregroundColor(.onGold) }
                        }
                        Text(option.title).font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.75)
                    }.frame(maxWidth:.infinity,minHeight:46)
                        .background(selected ? tint.opacity(0.17) : Color.panel,in:Capsule())
                        .overlay(Capsule().strokeBorder(selected ? tint : Color.clear,lineWidth:1.5))
                }.buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
            }
        }.dynamicTypeSize(...DynamicTypeSize.xxxLarge).accessibilityElement(children:.contain).accessibilityLabel("Màu chủ đề")
    }

    private func photoPicker(_ photos: [StoryPhoto]) -> some View {
        VStack(alignment:.leading,spacing:9) {
            HStack {
                Text("Chọn ảnh").font(.headline)
                Spacer()
                Text("\(chosen.count)/4").monospacedDigit().font(.subheadline.bold()).foregroundColor(.gold)
                    .accessibilityLabel(Text("Đã chọn \(chosen.count) trên 4 ảnh"))
            }
            if !photos.isEmpty || s.history.cursor != nil {
                ScrollView(.horizontal,showsIndicators:false) {
                    LazyHStack(spacing:10) {
                        ForEach(photos) { photo in
                            tile(photo)
                        }
                        if s.history.cursor != nil && s.errors["history"] == nil && !s.loading.contains("history") {
                            Button { loadNextPage() } label: {
                                VStack(spacing:5) { Image(systemName:"plus"); Text("Xem thêm").font(.footnote.bold()) }
                                    .frame(minWidth:84,minHeight:72).background(Color.panel,in:RoundedRectangle(cornerRadius:16))
                            }.buttonStyle(.plain)
                        }
                    }
                }
            }
            if s.loading.contains("history") { ProgressView().tint(.gold).frame(maxWidth:.infinity) }
            else if let error = s.errors["history"] {
                Text(error).font(.footnote).foregroundColor(.warningText)
                Button("Tải lại ảnh") { loadNextPage() }.frame(minHeight:44).foregroundColor(.gold)
            } else if owner.recap && !photos.isEmpty {
                Text("Video MP4 không tiếng · \(chosen.count * RecapVideo.secondsPerPhoto) giây. Ảnh hiện theo thứ tự bạn chọn, mỗi ảnh 2 giây.")
                    .font(.footnote).foregroundColor(.muted)
            } else if photos.count > 1 {
                Text(chosen.count == 4 ? "Bỏ chọn một ảnh để thay ảnh khác." : "Story ghép ảnh theo thứ tự bạn chọn.")
                    .font(.footnote).foregroundColor(.muted)
            }
        }
    }

    private func tile(_ photo: StoryPhoto) -> some View {
        let position = chosen.firstIndex(of:photo.id).map { $0 + 1 }
        let full = position == nil && chosen.count >= 4
        let image = frames.first { $0.photo == photo }?.image
        return Button { toggle(photo) } label: {
            StoryThumbnail(photo:photo,media:media,position:position,selectedImage:image,selectionFailed:failedID == photo.id)
                .id(photo.url?.absoluteString ?? photo.id)
        }.buttonStyle(.plain).disabled(full).opacity(full ? 0.55 : 1)
            .accessibilityLabel(Text(photo.label))
            .accessibilityValue(Text(position.map { "Ảnh số \($0)" } ?? "Chưa chọn"))
            .accessibilityAddTraits(position == nil ? [] : .isSelected)
    }

    private func loadNextPage() {
        typing = false
        Task {
            guard active else { return }
            let more = s.history.cursor != nil
            await s.load("history",force:!more,more:more)
        }
    }

    private var titleField: some View {
        VStack(alignment:.leading,spacing:8) {
            HStack {
                Text("Tiêu đề").font(.headline)
                Spacer()
                Text("\(title.count)/32").monospacedDigit().font(.footnote).foregroundColor(.muted)
            }
            TextField("Ngày của mình",text:Binding(get:{ title },set:{ value in
                title = String(value.split(whereSeparator: \.isNewline).joined(separator:" ").prefix(32))
            })).focused($typing).submitLabel(.done).onSubmit { typing = false }.fieldSkin()
                .accessibilityLabel("Tiêu đề")
        }
    }
}
