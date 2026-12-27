import SwiftUI
import AVKit

struct Avatar: View {
    var person: Person
    var size: CGFloat = 46
    var body: some View {
        ZStack {
            Circle().fill(person.id.utf8.first.map { $0 % 2 == 0 } == true ? Color(red:0.27,green:0.21,blue:0.41) : Color(red:0.15,green:0.31,blue:0.34))
            Text(person.initials).font(.system(size:size*0.34,weight:.bold,design:.rounded)).foregroundColor(.white)
            if let local = person.localAvatar { Image(local).resizable().scaledToFill() }
            else if let url = person.avatar.https { AsyncImage(url:url) { image in image.resizable().scaledToFill() } placeholder: { Color.clear } }
        }.frame(width:size,height:size).clipShape(Circle()).accessibilityHidden(true)
    }
}
struct Photo: View {
    var moment: Moment
    @EnvironmentObject var s: MobileStore
    @State private var attempt = 0
    var body: some View {
        ZStack {
            Color.panel
            if let image = s.faces[moment.id] { Image(uiImage:image).resizable().scaledToFill() }
            else if let art = moment.local { Image(art).resizable().scaledToFill() }
            else if let url = moment.image.https {
                AsyncImage(url:url, transaction: Transaction(animation:nil)) { phase in
                    switch phase {
                    case .success(let image): image.resizable().scaledToFill()
                    case .failure: Button { attempt += 1 } label: { Image(systemName:"arrow.clockwise").frame(width:48,height:48) }.accessibilityLabel("Tải lại ảnh")
                    default: ProgressView().tint(.gold)
                    }
                }.id(attempt)
            } else { Image(systemName:"photo").foregroundColor(.muted) }
            if moment.video.https != nil { Image(systemName:"play.fill").font(.title2).foregroundColor(.white).frame(width:52,height:52).background(Color.black.opacity(0.56),in:Circle()) }
        }.clipped().accessibilityLabel(Text(moment.caption.nonempty ?? "Ảnh của " + moment.name))
    }
}
struct EmptyPanel: View {
    var icon: String, title: String, detail: String
    var body: some View {
        VStack(spacing:10) {
            Image(systemName:icon).font(.system(size:36,weight:.semibold)).foregroundColor(.gold).padding(.bottom,6).accessibilityHidden(true)
            Text(title).font(.title3.weight(.bold)); Text(detail).foregroundColor(.muted).font(.subheadline)
        }.multilineTextAlignment(.center).padding(.horizontal,22).padding(.vertical,32).frame(maxWidth:.infinity)
    }
}
struct LoadState: View {
    var key: String
    @EnvironmentObject var s: MobileStore
    var body: some View {
        if let error = s.errors[key] {
            VStack { Text(error).multilineTextAlignment(.center).foregroundColor(.muted).font(.subheadline)
                Button("Thử lại") { Task { await s.load(key,force:true) } }.frame(minHeight:44) }.padding(12).frame(maxWidth:.infinity)
        } else if s.loading.contains(key) { ProgressView().frame(maxWidth:.infinity,minHeight:60).tint(.gold) }
    }
}
struct ScreenList<Content: View>: View {
    var tab: MobileStore.Tab
    @ViewBuilder var content: () -> Content
    @EnvironmentObject var s: MobileStore
    @Environment(\.accessibilityReduceMotion) var reduce
    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(showsIndicators:false) {
                LazyVStack(alignment:.leading,spacing:tab == .profile ? 12 : 16) {
                    Color.clear.frame(height:1).id("top")
                    content()
                    Color.clear.frame(height:8)
                }.frame(maxWidth:600).padding(.horizontal,tab == .profile ? 10 : 18).frame(maxWidth:.infinity)
            }.refreshable { await s.openTab(tab,force:true) }
            #if DEBUG && targetEnvironment(simulator)
            .task {
                guard tab == .profile, let check = ProcessInfo.processInfo.environment["QMST_SCREEN"], ["byday","pinned"].contains(check) else { return }
                try? await Task.sleep(nanoseconds:650_000_000)
                proxy.scrollTo("profile-filters",anchor:.top)
            }
            #endif
            .onReceive(NotificationCenter.default.publisher(for:.init("qmst.scroll"))) { event in
                if event.object as? Int == tab.rawValue { withAnimation(reduce ? nil : .easeOut(duration:0.24)) { proxy.scrollTo("top",anchor:.top) } }
            }
            .onReceive(NotificationCenter.default.publisher(for:.init("qmst.showMoment"))) { event in
                guard tab == .home, s.tab == .home, let id = event.object as? String else { return }
                withAnimation(reduce ? nil : .easeOut(duration:0.24)) { proxy.scrollTo("photo-" + id,anchor:.top) }
            }
        }
    }
}
struct Timeline: View {
    @EnvironmentObject var s: MobileStore
    @State private var tools = false
    var body: some View {
        ScreenList(tab:.home) {
            HStack(spacing:6) {
                Brand(); Spacer(minLength:0)
                Button { s.extra = .streak } label: {
                    HStack(spacing:4) { Image(systemName:"flame.fill"); Text("\(s.streak)").font(.headline).lineLimit(1) }
                        .dynamicTypeSize(...DynamicTypeSize.xLarge).padding(.horizontal,10).frame(minWidth:44,minHeight:44)
                        .foregroundColor(.gold).background(Color.gold.opacity(0.12),in:Capsule())
                }.accessibilityLabel("Chuỗi \(s.streak) ngày")
                RoundAction(symbol:"bubble.left",label:"Hộp thư") { s.tab = .inbox }
                    .overlay(alignment:.topTrailing) {
                        if s.unread > 0 { Circle().fill(Color.gold).frame(width:10,height:10).padding(4).allowsHitTesting(false) }
                    }
                RoundAction(symbol:"ellipsis",label:"Mở thêm công cụ") { tools = true }
            }
            if !s.banner.isEmpty { NoticeCard(message:s.banner) }
            Picker("Bảng ảnh",selection:$s.timelineFilter) {
                Text("Mới nhất").tag(TimelineFilter.latest)
                Text("Của mình").tag(TimelineFilter.mine)
            }.pickerStyle(.segmented)
                .onChange(of:s.timelineFilter) { _ in Task { await s.openTab(.home) } }
            let page = s.timeline
            let key = s.timelineFilter.rawValue
            if page.loaded && page.items.isEmpty && !s.hasMoreMoments && !s.loading.contains(key) && s.errors[key] == nil {
                EmptyPanel(icon:"photo.on.rectangle.angled",title:"Chưa có khoảnh khắc",detail:"Thử chụp một tấm để mở đầu ngày mới nhé.")
                Button("Mở camera") { s.tab = .camera }.buttonStyle(Press(primary:true))
            }
            ForEach(page.items) { m in
                MomentCell(moment:m).padding(.bottom,10).id("photo-" + m.id)
                    .onAppear { Task { await s.prefetchMoments(near:m.id) } }
            }
            if s.hasMoreMoments && !s.loading.contains(key) {
                if let error = s.errors[key] { Text(error).foregroundColor(.warningText) }
                Button(s.errors[key] == nil ? "Xem thêm ảnh" : "Thử tải tiếp") { Task { await s.load(key,more:true) } }.buttonStyle(Press())
            } else { LoadState(key:key) }
        }.sheet(isPresented:$tools) { Tools().notices(s).environmentObject(s) }
    }
}
struct MomentCell: View {
    var moment: Moment
    @EnvironmentObject var s: MobileStore
    @Environment(\.accessibilityReduceMotion) private var reduce
    var body: some View {
        let author = s.person(moment.userId,fallback:moment.author)
        let own = author.id == s.user?.id
        let liked = s.hearts.contains(moment.id)
        VStack(alignment:.leading,spacing:12) {
            HStack(spacing:12) {
                Avatar(person:author,size:44)
                VStack(alignment:.leading,spacing:3) {
                    Text(own ? "Bạn" : author.name).font(.headline).lineLimit(2)
                    Text(moment.date.relative).foregroundColor(.muted).font(.footnote)
                }
                Spacer()
                RoundAction(symbol:"arrow.up.left.and.arrow.down.right",label:"Xem toàn màn hình") { s.preview = moment }
            }
            Color.panel.aspectRatio(1,contentMode:.fit).overlay { Photo(moment:moment) }
                .clipShape(RoundedRectangle(cornerRadius:30,style:.continuous))
                .contentShape(Rectangle()).onTapGesture(count:2) { if !own { Task { await s.react(moment) } } }
                .onTapGesture { s.preview = moment }.accessibilityAddTraits(.isButton)
                .simultaneousGesture(DragGesture(minimumDistance:26).onEnded { drag in
                    let distance = drag.translation
                    guard abs(distance.width) > max(54,abs(distance.height) * 1.4) else { return }
                    Task {
                        if let next = await s.adjacentMoment(to:moment.id,step:distance.width < 0 ? 1 : -1) {
                            NotificationCenter.default.post(name:.init("qmst.showMoment"),object:next.id)
                        }
                    }
                })
            if !moment.caption.isEmpty { Text(moment.caption).font(.body.weight(.medium)).padding(.horizontal,4).fixedSize(horizontal:false,vertical:true) }
            if own { ActivityButton(photo:moment) }
            else {
                HStack(spacing:10) {
                    Button { s.openChat(author,reply:moment) } label: {
                        HStack { Image(systemName:"arrowshape.turn.up.left"); Text("Trả lời"); Spacer(); Image(systemName:"paperplane") }
                            .font(.subheadline.weight(.semibold)).padding(.horizontal,16).foregroundColor(.muted).frame(minHeight:48).background(Color.panel,in:Capsule())
                    }
                    RoundAction(symbol:liked ? "heart.fill":"heart", label:liked ? "Đã thả tim":"Thả tim",color:liked ? .berry : .pageText) { Task { await s.react(moment) } }
                        .disabled(liked || s.writing).animation(reduce ? nil : .spring(response:0.24,dampingFraction:0.63),value:liked)
                }
            }
        }
    }
}
struct PhotoViewer: View {
    var moment: Moment
    var browseHome = false
    @EnvironmentObject private var s: MobileStore
    @State private var selected: Moment?
    @State private var advancing = false
    @Environment(\.accessibilityReduceMotion) private var reduce
    var body: some View {
        let photo = selected ?? moment
        ViewerPage(moment:photo,browseHome:browseHome,move:move)
            .id(photo.id)
            .onAppear { if browseHome { Task { await s.prefetchMoments(near:photo.id) } } }
            .onDisappear {
                if browseHome, s.preview == nil, let target = selected?.id {
                    NotificationCenter.default.post(name:.init("qmst.showMoment"),object:target)
                }
            }
    }
    private func move(_ step: Int) {
        guard browseHome, !advancing else { return }
        advancing = true
        Task {
            defer { advancing = false }
            guard let next = await s.adjacentMoment(to:(selected ?? moment).id,step:step), s.preview?.id == moment.id else { return }
            withAnimation(reduce ? nil : .easeInOut(duration:0.16)) { selected = next }
        }
    }
}

private struct ViewerPage: View {
    let moment: Moment
    let browseHome: Bool
    let move: (Int) -> Void
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject var s: MobileStore
    @State private var zoom: CGFloat = 1
    @State private var video: AVPlayer?
    @State private var offset = CGSize.zero
    @State private var saved = CGSize.zero
    @State private var share: UIImage?
    @State private var shareError = false
    @State private var preparing = false
    var body: some View {
        VStack(spacing:12) {
            HStack { RoundAction(symbol:"xmark",label:"Đóng ảnh") { dismiss() }; Spacer(); Text(s.person(moment.userId,fallback:moment.author).name).font(.headline).lineLimit(1); Spacer()
                if video == nil { RoundAction(symbol:"square.and.arrow.up",label:"Chia sẻ ảnh") { prepareShare() }.disabled(preparing) }
                else { Color.clear.frame(width:46,height:46) }
            }.padding(.horizontal,16)
            Spacer()
            if let player = video { VideoPlayer(player:player).simultaneousGesture(DragGesture(minimumDistance:36).onEnded { swipe($0.translation) }) }
            else {
                zoomableImage
            }
            Spacer()
            if preparing { ProgressView() }
            if shareError { Text("Chưa tải được ảnh để chia sẻ.").foregroundColor(.warningText) }
            if !moment.caption.isEmpty { Text(moment.caption).lineLimit(4).multilineTextAlignment(.center).padding(.horizontal) }
            Text(moment.date.relative).font(.footnote).foregroundColor(.muted)
            ActivityButton(photo:moment).padding(.horizontal,16)
            if browseHome, let index = s.timeline.items.firstIndex(where:{ $0.id == moment.id }) {
                paging(index)
            }
        }.frame(maxWidth:.infinity,maxHeight:.infinity).background(Color.ink.ignoresSafeArea())
        .onAppear { if let url = moment.video.https { video = AVPlayer(url:url); video?.play() } }.onDisappear { video?.pause() }
        .sheet(isPresented:Binding(get:{share != nil},set:{ if !$0 { share = nil } })) { if let img = share { SharePhoto(image:img) } }
    }
    private func paging(_ index: Int) -> some View {
        let key = s.timelineFilter.rawValue
        let atEnd = index == s.timeline.items.count - 1
        return HStack(spacing:20) {
            RoundAction(symbol:"chevron.left",label:"Ảnh trước") { move(-1) }.disabled(index == 0).opacity(index == 0 ? 0.35 : 1)
            if atEnd && s.loading.contains(key) { ProgressView().tint(.gold) }
            else if atEnd && s.errors[key] != nil { Button("Thử tải tiếp") { move(1) } }
            else { Text("\(index + 1) / \(s.timeline.items.count)" + (s.hasMoreMoments ? "+" : "")).font(.footnote.monospacedDigit()).foregroundColor(.muted) }
            RoundAction(symbol:"chevron.right",label:"Ảnh tiếp theo") { move(1) }
                .disabled(atEnd && (!s.hasMoreMoments || s.loading.contains(key))).opacity(atEnd && !s.hasMoreMoments ? 0.35 : 1)
        }.padding(.bottom,8)
    }
    private func swipe(_ distance:CGSize) {
        guard zoom == 1 else { return }
        if abs(distance.width) > max(54,abs(distance.height) * 1.2) { move(distance.width < 0 ? 1 : -1) }
        else if distance.height > 100 { dismiss() }
        else if distance.height < -90 { move(1) }
    }
    private var zoomableImage: some View {
                Color.black.aspectRatio(1,contentMode:.fit).overlay {
                    Photo(moment:moment).scaleEffect(zoom).offset(offset)
                        .gesture(MagnificationGesture().onChanged { zoom = min(4,max(1,$0)) }.onEnded { _ in offset = .zero; saved = .zero })
                        .simultaneousGesture(DragGesture().onChanged { value in
                            if zoom > 1 { offset = CGSize(width:saved.width + value.translation.width,height:saved.height + value.translation.height) }
                        }.onEnded { value in
                            swipe(value.translation); saved = offset
                        }).onTapGesture(count:2) { zoom = zoom == 1 ? 2 : 1; offset = .zero; saved = .zero }
                }.clipped()
    }
    private func prepareShare() {
        if let cached = s.faces[moment.id] { share = cached; return }
        if let name = moment.local { share = UIImage(named:name); return }
        guard let url = moment.image.https else { shareError = true; return }
        preparing = true; shareError = false
        Task {
            defer { preparing = false }
            do {
                let (data,_) = try await URLSession.shared.data(from:url)
                guard data.count < 24*1024*1024, let image = UIImage(data:data) else { shareError = true; return }
                share = image
            } catch { shareError = true }
        }
    }
}
struct SharePhoto: UIViewControllerRepresentable {
    var image: UIImage
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems:[image],applicationActivities:nil) }
    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
struct Tools: View {
    var settings = false
    @State private var story:StoryEditor.Owner?
    @EnvironmentObject var s: MobileStore
    @Environment(\.dismiss) var dismiss
    var body: some View {
        NavigationView {
            ScrollView(showsIndicators:false) {
              VStack(alignment:.leading,spacing:12) {
                if !settings, let me = s.user {
                    Button { story = StoryEditor.Owner(id:me.id,session:s.sessionNumber) } label: {
                        HStack { Label("Story QMST",systemImage:"sparkles"); Spacer(); Image(systemName:"chevron.right").foregroundColor(.muted) }
                            .padding(16).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
                    }
                }
                AppearanceMenu()
                if settings && !s.isDemo && s.profileAccess.valid() {
                    Toggle("Hiện huy hiệu Gold",isOn:Binding(get:{ s.showBadge },set:{ visible in
                        Task { await s.saveBadge(visible) }
                    })).padding(16).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
                    .disabled(s.writing || s.loading.contains("profile-preferences"))
                }
                ForEach(ExtraPage.allCases) { page in
                    if page != .schedule || (s.gold && !s.isDemo) {
                        Button {
                            dismiss()
                            DispatchQueue.main.asyncAfter(deadline:.now()+0.4) { if s.user != nil { s.extra = page } }
                        } label: {
                            HStack { Label(page.rawValue,systemImage:page.icon); Spacer(); Image(systemName:"chevron.right").foregroundColor(.muted) }
                                .padding(16).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
                        }
                    }
                }
                if !settings, let me = s.user {
                    tool("film","QMST Recap") {
                        guard s.isDemo || s.profileAccess.valid() else { s.notice("QMST Recap dành cho tài khoản Gold còn hiệu lực."); return }
                        story = StoryEditor.Owner(id:me.id,session:s.sessionNumber,recap:true)
                    }
                    tool("camera.fill","Camera và Photobooth") { dismiss(); s.tab = .camera }
                    tool("photo.on.rectangle","Kỷ niệm và album") { dismiss(); s.timelineFilter = .mine; s.tab = .home }
                }
                if s.isDemo { Text("Bản thử chỉ dùng ảnh trên máy. Đăng nhập để đồng bộ với bạn bè.").foregroundColor(.muted) }
                if settings { UpdatePrompt(automatic:false) }
                Text("LocketQMST · " + (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")).font(.footnote).foregroundColor(.muted)
              }.padding(18)
            }.background(Color.ink.ignoresSafeArea()).navigationTitle(settings ? "Cài đặt" : "Tiện ích").toolbar { ToolbarItem(placement:.confirmationAction) { Button("Xong") { dismiss() } } }
        }.navigationViewStyle(.stack).tint(.gold)
        .fullScreenCover(item:$story) { owner in StoryEditor(owner:owner).notices(s).environmentObject(s) }
    }
    private func tool(_ symbol:String,_ label:String,action:@escaping () -> Void) -> some View {
        Button(action:action) {
            HStack { Label(label,systemImage:symbol); Spacer(); Image(systemName:"chevron.right").foregroundColor(.muted) }
                .padding(16).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
        }
    }
}
