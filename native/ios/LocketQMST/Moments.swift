import SwiftUI
import AVKit

struct Avatar: View {
    var person: Person
    var size: CGFloat = 46
    var body: some View {
        ZStack {
            Circle().fill(person.id.utf8.first.map { $0 % 2 == 0 } == true ? Color(red:0.27,green:0.21,blue:0.41) : Color(red:0.15,green:0.31,blue:0.34))
            Text(person.initials).font(.system(size:size*0.34,weight:.bold,design:.rounded)).foregroundColor(.white)
            if let url = person.avatar.https { AsyncImage(url:url) { image in image.resizable().scaledToFill() } placeholder: { Color.clear } }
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
            if moment.video.https != nil { Image(systemName:"play.fill").font(.title2).foregroundColor(.white).frame(width:52,height:52).background(.ultraThinMaterial,in:Circle()) }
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
                LazyVStack(alignment:.leading,spacing:16) {
                    Color.clear.frame(height:1).id("top")
                    content()
                    Color.clear.frame(height:8)
                }.frame(maxWidth:600).padding(.horizontal,18).frame(maxWidth:.infinity)
            }.refreshable { await s.openTab(tab,force:true) }
            .onReceive(NotificationCenter.default.publisher(for:.init("qmst.scroll"))) { event in
                if event.object as? Int == tab.rawValue { withAnimation(reduce ? nil : .easeOut(duration:0.24)) { proxy.scrollTo("top",anchor:.top) } }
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
                RoundAction(symbol:"bell",label:"Thông báo") { s.extra = .activity }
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
            let page = s.timelineFilter == .mine ? s.history : s.feed
            let key = s.timelineFilter.rawValue
            if page.loaded && page.items.isEmpty && !s.loading.contains(key) && s.errors[key] == nil {
                EmptyPanel(icon:"photo.on.rectangle.angled",title:"Chưa có khoảnh khắc",detail:"Thử chụp một tấm để mở đầu ngày mới nhé.")
                Button("Mở camera") { s.tab = .camera }.buttonStyle(Press(primary:true))
            }
            ForEach(page.items) { m in MomentCell(moment:m).padding(.bottom,10) }
            LoadState(key:key)
            if page.cursor != nil && !s.loading.contains(key) { Button("Xem thêm ảnh") { Task { await s.load(key,more:true) } }.buttonStyle(Press()) }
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
            if !moment.caption.isEmpty { Text(moment.caption).font(.body.weight(.medium)).padding(.horizontal,4).fixedSize(horizontal:false,vertical:true) }
            if !own {
                HStack(spacing:10) {
                    Button { s.openChat(author,reply:moment) } label: {
                        HStack { Image(systemName:"arrowshape.turn.up.left"); Text("Trả lời"); Spacer(); Image(systemName:"paperplane") }
                            .font(.subheadline.weight(.semibold)).padding(.horizontal,16).foregroundColor(.muted).frame(minHeight:48).background(Color.panel,in:Capsule())
                    }
                    RoundAction(symbol:liked ? "heart.fill":"heart", label:liked ? "Đã thả tim":"Thả tim",color:liked ? .pink : .white) { Task { await s.react(moment) } }
                        .disabled(liked || s.writing).animation(reduce ? nil : .spring(response:0.24,dampingFraction:0.63),value:liked)
                }
            }
        }
    }
}
struct PhotoViewer: View {
    var moment: Moment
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
            HStack { RoundAction(symbol:"xmark",label:"Đóng ảnh") { dismiss() }; Spacer(); Text(moment.name).font(.headline); Spacer()
                if video == nil { RoundAction(symbol:"square.and.arrow.up",label:"Chia sẻ ảnh") { prepareShare() }.disabled(preparing) }
                else { Color.clear.frame(width:46,height:46) }
            }.padding(.horizontal,16)
            Spacer()
            if let player = video { VideoPlayer(player:player) }
            else {
                zoomableImage
            }
            Spacer()
            if preparing { ProgressView() }
            if shareError { Text("Chưa tải được ảnh để chia sẻ.").foregroundColor(.orange) }
            if !moment.caption.isEmpty { Text(moment.caption).lineLimit(4).multilineTextAlignment(.center).padding(.horizontal) }
            Text(moment.date.relative).font(.footnote).foregroundColor(.muted).padding(.bottom,16)
        }.frame(maxWidth:.infinity,maxHeight:.infinity).background(Color.black.ignoresSafeArea())
        .onAppear { if let url = moment.video.https { video = AVPlayer(url:url); video?.play() } }.onDisappear { video?.pause() }
        .sheet(isPresented:Binding(get:{share != nil},set:{ if !$0 { share = nil } })) { if let img = share { SharePhoto(image:img) } }
    }
    private var zoomableImage: some View {
                Color.black.aspectRatio(1,contentMode:.fit).overlay {
                    Photo(moment:moment).scaleEffect(zoom).offset(offset)
                        .gesture(MagnificationGesture().onChanged { zoom = min(4,max(1,$0)) }.onEnded { _ in offset = .zero; saved = .zero })
                        .simultaneousGesture(DragGesture().onChanged { value in
                            if zoom > 1 { offset = CGSize(width:saved.width + value.translation.width,height:saved.height + value.translation.height) }
                        }.onEnded { value in
                            if zoom == 1 && value.translation.height > 100 { dismiss() }; saved = offset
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
struct ProfileScreen: View {
    @EnvironmentObject var s: MobileStore
    @State private var tools = false
    @State private var signOut = false
    @State private var story: StoryEditor.Owner?
    var body: some View {
        ScreenList(tab:.profile) {
            HStack { Text("Cá nhân").font(.largeTitle.bold()); Spacer(); RoundAction(symbol:"gearshape",label:"Cài đặt và công cụ") { tools = true } }
            if let me = s.user {
                HStack(spacing:18) {
                    Avatar(person:me,size:76)
                    VStack(alignment:.leading,spacing:4) {
                        Text(me.name).font(.title2.bold()).lineLimit(2)
                        if !me.username.isEmpty { Text("@" + me.username).foregroundColor(.muted).font(.subheadline) }
                        if s.gold { Label("Gold",systemImage:"star.fill").font(.caption.bold()).foregroundColor(.gold) }
                    }
                    Spacer(minLength:0); RoundAction(symbol:"pencil",label:"Chỉnh sửa hồ sơ") {s.extra = .edit}
                }
            }
            Button {s.extra = .streak} label: { HStack { Label("Chuỗi \(s.streak) ngày",systemImage:"flame.fill").font(.headline).foregroundColor(.gold); Spacer(); Text(s.streak > 0 ? "Giữ nhịp nhé!":"Bắt đầu hôm nay").font(.footnote).foregroundColor(.muted) }.padding(18).background(Color.panel,in:RoundedRectangle(cornerRadius:22)) }.buttonStyle(.plain)
            if let me = s.user {
                Button { story = StoryEditor.Owner(id:me.id, session:s.sessionNumber) } label: {
                    HStack(spacing:12) {
                        Image(systemName:"rectangle.portrait.on.rectangle.portrait.angled")
                            .font(.title2).foregroundColor(.gold).accessibilityHidden(true)
                        VStack(alignment:.leading,spacing:4) {
                            Text("Story QMST").font(.headline)
                            Text("Ghép tối đa 4 ảnh thành một story").font(.subheadline).foregroundColor(.muted)
                        }
                        Spacer()
                        Image(systemName:"chevron.right").foregroundColor(.muted).accessibilityHidden(true)
                    }.padding(18).background(Color.panel,in:RoundedRectangle(cornerRadius:22))
                }.buttonStyle(.plain).disabled(s.signingOut)
            }
            if !s.isDemo {
                Button { s.studio = StudioRoute(id:"recap") } label: {
                    HStack(spacing:12) {
                        Image(systemName:"film").font(.title2).foregroundColor(.gold)
                        VStack(alignment:.leading,spacing:4) {
                            Text("QMST Recap").font(.headline)
                            Text("Ghép ảnh kỷ niệm thành video").font(.subheadline).foregroundColor(.muted)
                        }
                        Spacer()
                        Image(systemName:"chevron.right").foregroundColor(.muted)
                    }.padding(18).background(Color.panel,in:RoundedRectangle(cornerRadius:22))
                }.buttonStyle(.plain).accessibilityHint("Mở trình tạo video trong ứng dụng")
            }
            Text("Khoảnh khắc của bạn").font(.title3.bold()).padding(.top,8)
            LazyVGrid(columns:[GridItem(.adaptive(minimum:88,maximum:166),spacing:7)],spacing:7) {
                ForEach(s.history.items) { moment in
                    Button { s.preview = moment } label: { Color.panel.aspectRatio(1,contentMode:.fit).overlay { Photo(moment:moment) }.clipShape(RoundedRectangle(cornerRadius:16,style:.continuous)) }.buttonStyle(.plain)
                }
            }
            LoadState(key:"history")
            if s.history.loaded && s.history.items.isEmpty { EmptyPanel(icon:"photo",title:"Chưa có ảnh",detail:"Những khoảnh khắc bạn đăng sẽ xuất hiện ở đây.") }
            if s.history.cursor != nil { Button("Xem thêm ảnh") { Task { await s.load("history",more:true) } }.buttonStyle(Press()) }
            Button(s.isDemo ? "Rời bản thử":"Đăng xuất") { signOut = true }.frame(maxWidth:.infinity,minHeight:52).foregroundColor(.pink).disabled(s.writing || s.signingOut)
        }.sheet(isPresented:$tools) { Tools().notices(s).environmentObject(s) }
        #if DEBUG && targetEnvironment(simulator)
        .onAppear {
            if s.isDemo, let me = s.user, ProcessInfo.processInfo.environment["QMST_SCREEN"] == "story" {
                story = StoryEditor.Owner(id:me.id,session:s.sessionNumber)
            }
        }
        #endif
        .fullScreenCover(item:$story) { owner in StoryEditor(owner:owner).notices(s).environmentObject(s) }
        .confirmationDialog(s.isDemo ? "Rời bản thử? Ảnh thử sẽ được xóa khỏi bộ nhớ.":"Đăng xuất trên máy này?",isPresented:$signOut,titleVisibility:.visible) {
            Button(s.isDemo ? "Rời bản thử":"Đăng xuất",role:.destructive) { Task { await s.signOut() } }; Button("Hủy", role:.cancel) {}
        }
    }
}
struct Tools: View {
    @EnvironmentObject var s: MobileStore
    @Environment(\.dismiss) var dismiss
    var body: some View {
        NavigationView {
            ScrollView(showsIndicators:false) {
              VStack(alignment:.leading,spacing:12) {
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
                if s.isDemo { Section { Text("Bản thử chỉ dùng ảnh trên máy. Hãy đăng nhập để đồng bộ với bạn bè và dùng bộ công cụ mở rộng.") } }
                else {
                    Section(header:Text("Công cụ mở rộng"),footer:Text("Các công cụ này mở phiên bản web trong ứng dụng và cần kết nối mạng.")) {
                        tool("camera","camera.filters","Studio, video & Photobooth")
                        tool("recap","film","QMST Recap")
                        tool("streak","flame","Chuỗi đôi và khiên")
                        tool("profile","person.crop.circle","Hồ sơ và kỷ niệm")
                        tool("settings","gearshape","Cài đặt tài khoản")
                    }
                }
                Section { Text("LocketQMST · 2.0.0").font(.footnote).foregroundColor(.muted) }
              }.padding(18)
            }.background(Color.ink.ignoresSafeArea()).navigationTitle("Thêm").toolbar { ToolbarItem(placement:.confirmationAction) { Button("Xong") { dismiss() } } }
        }.navigationViewStyle(.stack).preferredColorScheme(.dark).tint(.gold)
    }
    func tool(_ key:String,_ symbol:String,_ label:String) -> some View {
        Button { dismiss(); DispatchQueue.main.asyncAfter(deadline:.now()+0.38) { if s.user != nil && !s.isDemo { s.studio = StudioRoute(id:key) } } } label: {
            HStack { Label(label,systemImage:symbol); Spacer(); Image(systemName:"chevron.right").foregroundColor(.muted) }.frame(minHeight:44)
        }
    }
}
