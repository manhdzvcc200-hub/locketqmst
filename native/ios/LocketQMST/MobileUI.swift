import SwiftUI
import AVKit
import WebKit

extension Color {
    static let ink = Color(red:0.041, green:0.042, blue:0.055)
    static let panel = Color(red:0.105, green:0.107, blue:0.129)
    static let edge = Color.white.opacity(0.14)
    static let muted = Color(red:0.73, green:0.73, blue:0.77)
    static let gold = Color(red:1, green:0.82, blue:0.32)
}
struct Press: ButtonStyle {
    var primary = false
    @Environment(\.accessibilityReduceMotion) var reduced
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).multilineTextAlignment(.center)
            .foregroundColor(primary ? .ink : .white).padding(.horizontal,16).padding(.vertical,14)
            .frame(maxWidth:.infinity,minHeight:54).background(primary ? Color.gold : .panel,in:Capsule())
            .scaleEffect(configuration.isPressed && !reduced ? 0.976 : 1)
            .opacity(configuration.isPressed ? 0.78 : 1)
            .animation(reduced ? nil : .easeOut(duration:0.12),value:configuration.isPressed)
    }
}
struct RoundAction: View {
    let symbol: String, label: String
    var color: Color = .white
    let action: () -> Void
    var body: some View {
        Button(action:action) { Image(systemName:symbol).font(.system(size:19,weight:.semibold)).frame(width:46,height:46)
            .foregroundColor(color).background(Color.panel,in:Circle()) }.accessibilityLabel(Text(label))
    }
}
struct Brand: View {
    var body: some View {
        HStack(spacing:9) {
            Image(systemName:"heart.fill").font(.system(size:16,weight:.black)).foregroundColor(.ink)
                .frame(width:32,height:32).background(Color.gold,in:RoundedRectangle(cornerRadius:11,style:.continuous)).rotationEffect(.degrees(-8)).accessibilityHidden(true)
            (Text("Locket") + Text("QMST").foregroundColor(.gold)).font(.system(.title2,design:.rounded).weight(.black)).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .lineLimit(1).minimumScaleFactor(0.60).allowsTightening(true)
        }.accessibilityElement(children:.combine).accessibilityLabel("LocketQMST")
    }
}
struct NoticeCard: View {
    let message: String
    var dismiss: (() -> Void)? = nil
    var maxTextHeight: CGFloat = 180
    @State private var textHeight: CGFloat = 44
    private var label: some View {
        Text(message).font(.callout.weight(.medium)).foregroundColor(.white)
            .fixedSize(horizontal:false,vertical:true).frame(maxWidth:.infinity,alignment:.leading)
            .padding(.vertical,9)
    }
    var body: some View {
        HStack(spacing:10) {
            Image(systemName:"bell.fill").font(.system(size:18)).foregroundColor(.gold).accessibilityHidden(true)
            if let dismiss = dismiss {
                ScrollView(showsIndicators:false) {
                    label.background(GeometryReader { proxy in
                        Color.clear.onAppear { textHeight = proxy.size.height }
                            .onChange(of:proxy.size.height) { textHeight = $0 }
                    })
                }.frame(height:min(maxTextHeight,textHeight.rounded(.up)))
                Button(action:dismiss) {
                    Image(systemName:"xmark").font(.system(size:18,weight:.medium)).foregroundColor(.muted).frame(width:44,height:44).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel("Đóng thông báo")
            } else { label }
        }.padding(.leading,14).padding(.trailing,dismiss == nil ? 14 : 4).padding(.vertical,4)
            .background(Color(red:0.153,green:0.141,blue:0.118),in:RoundedRectangle(cornerRadius:18))
            .overlay(RoundedRectangle(cornerRadius:18).stroke(Color.gold.opacity(0.28),lineWidth:1))
    }
}

// A sheet has its own safe area. Give its notice real space above the content
// rather than placing it behind a presented view or on top of navigation items.
private struct NoticeHost: ViewModifier {
    @ObservedObject var store: MobileStore
    let visible: Bool
    func body(content:Content) -> some View {
        GeometryReader { area in
            VStack(spacing:0) {
                if visible, let message = store.toast {
                    NoticeCard(message:message,dismiss:{ store.toast = nil },maxTextHeight:max(54,area.size.height*0.38))
                        .id(message).frame(maxWidth:560).padding(.horizontal,14).padding(.vertical,7)
                        .layoutPriority(1)
                }
                content.frame(maxWidth:.infinity,maxHeight:.infinity).clipped()
            }.frame(width:area.size.width,height:area.size.height)
        }.background(Color.ink.ignoresSafeArea())
    }
}
extension View {
    func notices(_ store:MobileStore, visible:Bool = true) -> some View {
        modifier(NoticeHost(store:store,visible:visible))
    }
}

struct NativeRoot: View {
    @StateObject private var store = MobileStore()
    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        ZStack {
            Color.ink.ignoresSafeArea()
            if store.launching { VStack(spacing:24) { Brand(); ProgressView().tint(.gold) } }
            else if store.user != nil {
                Tabs().id(store.sessionNumber).notices(store,visible:store.extra == nil && store.chat == nil && store.preview == nil && store.studio == nil)
            }
            else { Welcome() }
        }.foregroundColor(.white).tint(.gold).preferredColorScheme(.dark)
        .environmentObject(store).task { await store.start() }
        .animation(reduced ? nil : .easeOut(duration:0.24),value:store.user?.id)
        .sheet(isPresented:$store.showLogin) { SignIn().environmentObject(store).preferredColorScheme(.dark) }
        .sheet(item:$store.extra) { page in ExtraScreen(page:page).notices(store).environmentObject(store).preferredColorScheme(.dark) }
        .sheet(item:$store.chat) { route in Conversation(route:route).notices(store).environmentObject(store).preferredColorScheme(.dark) }
        .fullScreenCover(item:$store.preview) { moment in PhotoViewer(moment:moment).notices(store).environmentObject(store).preferredColorScheme(.dark) }
        .fullScreenCover(item:$store.studio,onDismiss:{
            guard store.user != nil, !store.isDemo else { return }
            Task { await store.restore(); await store.openTab(store.tab,force:store.tab == .friends || store.tab == .inbox) }
        }) { route in StudioPanel(route:route).notices(store).preferredColorScheme(.dark) }
    }
}
struct Welcome: View {
    @EnvironmentObject private var s: MobileStore
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var shown = false
    var body: some View {
        GeometryReader { g in
            ScrollView(showsIndicators:false) {
                VStack(spacing:0) {
                    Brand().padding(.top,22)
                    Spacer(minLength:18)
                    Image("postcards").resizable().scaledToFit().frame(maxWidth:390,maxHeight:min(336,max(170,g.size.height * 0.38)))
                        .background(RadialGradient(colors:[Color.purple.opacity(0.21),.clear],center:.center,startRadius:10,endRadius:204))
                        .offset(y:shown || reduced ? 0 : 9).scaleEffect(shown || reduced ? 1 : 0.95).accessibilityHidden(true)
                    Spacer(minLength:16)
                    VStack(spacing:10) {
                        (Text("Mỗi ngày,\n") + Text("gần nhau hơn.").foregroundColor(.gold))
                            .font(.system(.largeTitle,design:.rounded).weight(.black)).multilineTextAlignment(.center).fixedSize(horizontal:false,vertical:true)
                        Text("Chia sẻ những điều nhỏ xíu trong ngày với hội bạn thân.").font(.body).foregroundColor(.muted)
                            .multilineTextAlignment(.center).frame(maxWidth:292).fixedSize(horizontal:false,vertical:true)
                    }
                    Spacer(minLength:26)
                    if !s.loginMessage.isEmpty {
                        Text(s.loginMessage).foregroundColor(.orange).font(.footnote).multilineTextAlignment(.center).padding(.bottom,6)
                        Button("Kiểm tra kết nối") { Task { await s.restore() } }.frame(minHeight:44).disabled(s.loading.contains("bootstrap"))
                    }
                    Button { s.showLogin = true } label: { HStack(spacing:10) { Text("Đăng nhập"); Image(systemName:"arrow.right").accessibilityHidden(true) } }.buttonStyle(Press(primary:true))
                    Button("Thử với ảnh mẫu") { s.demo() }.foregroundColor(.muted).font(.subheadline.weight(.semibold)).frame(minHeight:52).padding(.top,4)
                }.frame(maxWidth:440,minHeight:max(0,g.size.height-16)).frame(maxWidth:.infinity).padding(.horizontal,24).padding(.bottom,12)
            }
        }.onAppear { withAnimation(reduced ? nil : .spring(response:0.48,dampingFraction:0.8)) { shown = true } }
    }
}
struct SignIn: View {
    @EnvironmentObject var s: MobileStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var password = ""
    @State private var visible = false
    @FocusState private var focus: Field?
    enum Field { case name, password }
    func submit() {
        if s.signingIn { return }; focus = nil
        Task { await s.signIn(name,password:password); password = "" }
    }
    var body: some View {
        ScrollView(showsIndicators:false) {
            VStack(alignment:.leading,spacing:20) {
                HStack { Brand(); Spacer(); RoundAction(symbol:"xmark",label:"Đóng") { dismiss() }.disabled(s.signingIn) }
                VStack(alignment:.leading,spacing:8) {
                    Text("Chào bạn!").font(.system(.largeTitle,design:.rounded).weight(.black))
                    Text("Dùng tài khoản Locket của bạn để tiếp tục.").foregroundColor(.muted)
                }.padding(.top,14)
                VStack(alignment:.leading,spacing:8) {
                    Text("Email hoặc số điện thoại").font(.subheadline.bold())
                    TextField("Tài khoản Locket",text:$name).textContentType(.username).textInputAutocapitalization(.never)
                        .autocorrectionDisabled().focused($focus,equals:.name).submitLabel(.next).onSubmit { focus = .password }.fieldSkin()
                }
                VStack(alignment:.leading,spacing:8) {
                    Text("Mật khẩu").font(.subheadline.bold())
                    HStack {
                        Group { if visible { TextField("Nhập mật khẩu",text:$password) } else { SecureField("Nhập mật khẩu",text:$password) } }
                            .textContentType(.password).textInputAutocapitalization(.never).autocorrectionDisabled().focused($focus,equals:.password)
                            .submitLabel(.go).onSubmit(submit)
                        Button { visible.toggle() } label: { Image(systemName:visible ? "eye.slash":"eye").frame(width:44,height:44) }.accessibilityLabel(visible ? "Ẩn mật khẩu":"Hiện mật khẩu")
                    }.fieldSkin()
                }
                if !s.loginMessage.isEmpty { Text(s.loginMessage).foregroundColor(.orange).font(.callout) }
                Button(action:submit) { if s.signingIn { ProgressView().tint(.ink) } else { Text("Đăng nhập") } }
                    .buttonStyle(Press(primary:true)).disabled(s.signingIn)
                Label("LocketQMST là ứng dụng độc lập. Thông tin đăng nhập được chuyển qua máy chủ locketqmst.vercel.app để kết nối Locket. Ứng dụng không lưu mật khẩu.",systemImage:"info.circle")
                    .font(.footnote).foregroundColor(.muted).fixedSize(horizontal:false,vertical:true)
            }.frame(maxWidth:460).padding(22).frame(maxWidth:.infinity)
        }.background(Color.ink.ignoresSafeArea()).tint(.gold).interactiveDismissDisabled(s.signingIn)
    }
}
extension View {
    func fieldSkin() -> some View {
        self.padding(.horizontal,16).frame(minHeight:56).background(Color.panel,in:RoundedRectangle(cornerRadius:18,style:.continuous))
    }
}
struct Tabs: View {
    @EnvironmentObject var s: MobileStore
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var textSize
    @StateObject private var editor = PhotoEditor()
    @State private var visited: Set<MobileStore.Tab> = [.home]
    var body: some View {
        VStack(spacing:0) {
            if s.isDemo {
                HStack(spacing:8) {
                    Image(systemName:"eye").font(.system(size:18)).foregroundColor(.gold).accessibilityHidden(true)
                    Text(textSize.isAccessibilitySize ? "Bản thử" : "Bản thử trên máy").font(.footnote.weight(.semibold)).foregroundColor(.muted)
                    Spacer()
                    Button("Thoát") { Task { await s.signOut() } }.font(.subheadline.weight(.bold)).frame(minWidth:48,minHeight:44).fixedSize()
                }.dynamicTypeSize(...DynamicTypeSize.accessibility2).padding(.horizontal,20)
            }
            ZStack(alignment:.top) {
                ForEach(MobileStore.Tab.allCases, id:\.rawValue) { tab in
                    if visited.contains(tab) || s.tab == tab {
                        Group {
                            switch tab {
                            case .home: Timeline()
                            case .friends: Contacts()
                            case .camera: if s.tab == tab { CaptureScreen(editor:editor) }
                            case .inbox: Inbox()
                            case .profile: ProfileScreen()
                            }
                        }.frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.top)
                            .opacity(tab == s.tab ? 1 : 0).allowsHitTesting(tab == s.tab).accessibilityHidden(tab != s.tab)
                    }
                }
            }
            HStack(spacing:0) {
                ForEach(MobileStore.Tab.allCases,id:\.rawValue) { button($0) }
            }.padding(.top,8).padding(.bottom,6).padding(.horizontal,6).frame(maxWidth:640)
                .background(Color.ink.ignoresSafeArea(edges:.bottom)).overlay(alignment:.top) { Divider().opacity(0.7) }
        }.onChange(of:s.tab) { visited.insert($0) }
            .onChange(of:s.draft == nil) { empty in if empty { editor.reset() } }
            .task(id:s.tab) { await s.openTab(s.tab) }
            .animation(reduced ? nil : .easeOut(duration:0.17),value:s.tab)
    }
    func button(_ tab: MobileStore.Tab) -> some View {
        let current = s.tab == tab
        return Button {
            if current { NotificationCenter.default.post(name:.init("qmst.scroll"),object:tab.rawValue) }
            else { UISelectionFeedbackGenerator().selectionChanged(); s.tab = tab }
        } label: {
            VStack(spacing:4) {
                if tab == .camera {
                    Image(systemName:"camera.fill").font(.system(size:24,weight:.semibold)).foregroundColor(.ink).frame(width:56,height:48)
                        .background(Color.gold,in:RoundedRectangle(cornerRadius:19,style:.continuous)).overlay(alignment:.topTrailing) {
                            if s.draft != nil || !editor.frames.isEmpty { Circle().fill(.white).frame(width:10,height:10) }
                        }
                } else {
                    Image(systemName:tab.symbol + (current ? ".fill":"")).font(.system(size:22,weight:.medium)).frame(height:26)
                        .overlay(alignment:.topTrailing) { if tab == .inbox && s.unread > 0 { Circle().fill(Color.gold).frame(width:10,height:10).offset(x:6,y:-2) } }
                    if !textSize.isAccessibilitySize { Text(tab.title).font(.caption2.weight(current ? .bold : .medium)).lineLimit(1).minimumScaleFactor(0.8) }
                }
            }.frame(maxWidth:.infinity,minHeight:52).foregroundColor(current ? .gold : .muted).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(Text(tab.title)).accessibilityAddTraits(current ? .isSelected : [])
    }
}
struct StudioPanel: View {
    var route: StudioRoute
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        VStack(spacing:0) {
            HStack { Button { dismiss() } label: { Label("Trở về",systemImage:"chevron.left").frame(minHeight:44) }; Spacer(); Text("Công cụ mở rộng").font(.headline) }
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge).padding(.horizontal,18)
            StudioBridge(page:route.id)
        }.background(Color.ink.ignoresSafeArea()).tint(.gold)
    }
}
struct StudioBridge: UIViewControllerRepresentable {
    var page: String
    func makeUIViewController(context: Context) -> WebViewController {
        let controller = WebViewController(); controller.startPage = page; return controller
    }
    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}
