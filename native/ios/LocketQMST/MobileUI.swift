import SwiftUI
import AVKit
import WebKit

enum AppAppearance: String, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }
    static let key = "qmst.appearance"
    static var saved: AppAppearance {
        AppAppearance(rawValue:UserDefaults.standard.string(forKey:key) ?? "") ?? .system
    }
    var style: UIUserInterfaceStyle {
        switch self { case .system: return .unspecified; case .light: return .light; case .dark: return .dark }
    }
    var title: String {
        switch self { case .system: return "Theo máy"; case .light: return "Sáng"; case .dark: return "Tối" }
    }
    var symbol: String {
        switch self { case .system: return "circle.lefthalf.filled"; case .light: return "sun.max.fill"; case .dark: return "moon.fill" }
    }
}

extension UIColor {
    static func qmst(_ light: Int, _ dark: Int) -> UIColor {
        UIColor { traits in
            let value = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red:CGFloat((value >> 16) & 255)/255,green:CGFloat((value >> 8) & 255)/255,
                           blue:CGFloat(value & 255)/255,alpha:1)
        }
    }
    static let qmstPage = UIColor.qmst(0xfffdf9,0x0b0b0e)
}
extension Color {
    static let ink = Color(uiColor:.qmstPage)
    static let pageText = Color(uiColor:.label)
    static let profileSurface = Color(uiColor:.qmst(0xffffff,0x161519))
    static let profileControl = Color(uiColor:.qmst(0xf4f3f5,0x232226))
    static let profileTint = Color(uiColor:.qmst(0xffefbf,0x302a18))
    static let panel = Color(uiColor:.qmst(0xefedf0,0x1c1c21))
    static let edge = Color.pageText.opacity(0.14)
    static let muted = Color(uiColor:.qmst(0x555460,0xbcbcc7))
    static let gold = Color(uiColor:.qmst(0x815200,0xffd252))
    static let sunFill = Color(red:1,green:0.824,blue:0.322)
    static let onGold = Color(red:0.043,green:0.043,blue:0.055)
    static let noticeFill = Color(uiColor:.qmst(0xfff3d5,0x27241e))
    static let warningText = Color(uiColor:.qmst(0x923810,0xffae84))
    static let berry = Color(uiColor:.qmst(0xb01241,0xff7295))
}

struct AppearanceMenu: View {
    @AppStorage(AppAppearance.key) private var selection: AppAppearance = .system
    var compact = false
    var body: some View {
        Menu {
            Picker("Giao diện",selection:$selection) {
                ForEach(AppAppearance.allCases) { choice in
                    Label(choice.title,systemImage:choice.symbol).tag(choice)
                }
            }
        } label: {
            if compact {
                Image(systemName:selection.symbol).font(.system(size:19,weight:.semibold)).frame(width:46,height:46)
                    .foregroundColor(.pageText).background(Color.panel,in:Circle())
            } else {
                HStack(spacing:12) {
                    Image(systemName:selection.symbol).font(.system(size:20)).foregroundColor(.gold)
                    VStack(alignment:.leading,spacing:3) {
                        Text("Giao diện").font(.headline).foregroundColor(.pageText)
                        Text(selection.title).font(.subheadline).foregroundColor(.muted)
                    }
                    Spacer()
                    Image(systemName:"chevron.up.chevron.down").foregroundColor(.muted)
                }.padding(16).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
            }
        }.accessibilityLabel("Giao diện").accessibilityValue(Text(selection.title))
    }
}
struct Press: ButtonStyle {
    var primary = false
    @Environment(\.accessibilityReduceMotion) var reduced
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).multilineTextAlignment(.center)
            .foregroundColor(primary ? .onGold : .pageText).padding(.horizontal,16).padding(.vertical,14)
            .frame(maxWidth:.infinity,minHeight:54).background(primary ? Color.sunFill : .panel,in:Capsule())
            .scaleEffect(configuration.isPressed && !reduced ? 0.976 : 1)
            .opacity(configuration.isPressed ? 0.78 : 1)
            .animation(reduced ? nil : .easeOut(duration:0.12),value:configuration.isPressed)
    }
}
struct RoundAction: View {
    let symbol: String, label: String
    var color: Color = .pageText
    let action: () -> Void
    var body: some View {
        Button(action:action) { Image(systemName:symbol).font(.system(size:19,weight:.semibold)).frame(width:46,height:46)
            .foregroundColor(color).background(Color.panel,in:Circle()) }.accessibilityLabel(Text(label))
    }
}
struct Brand: View {
    var body: some View {
        HStack(spacing:9) {
            Image("brandmark").resizable().scaledToFit().frame(width:34,height:34).accessibilityHidden(true)
            Text("LocketQMST").foregroundColor(.gold).font(.system(size:20,weight:.heavy,design:.rounded)).tracking(-0.5)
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
        Text(message).font(.callout.weight(.medium)).foregroundColor(.pageText)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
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
            .background(Color.noticeFill,in:RoundedRectangle(cornerRadius:18))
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
    @AppStorage(AppAppearance.key) private var appearance: AppAppearance = .system
    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        ZStack {
            Color.ink.ignoresSafeArea()
            if store.launching { VStack(spacing:24) { Brand(); ProgressView().tint(.gold) } }
            else if store.user != nil {
                Tabs().id(store.sessionNumber).notices(store,visible:store.extra == nil && store.chat == nil && store.preview == nil && store.studio == nil)
            }
            else { Welcome() }
        }.foregroundColor(.pageText).tint(.gold)
        .environmentObject(store).task { await store.start() }
        .onChange(of:appearance) { choice in
            (UIApplication.shared.delegate as? AppDelegate)?.window?.overrideUserInterfaceStyle = choice.style
        }
        .animation(reduced ? nil : .easeOut(duration:0.24),value:store.user?.id)
        .sheet(isPresented:$store.showLogin) { SignIn().environmentObject(store) }
        .sheet(item:$store.extra) { page in ExtraScreen(page:page).notices(store).environmentObject(store) }
        .sheet(item:$store.chat) { route in Conversation(route:route).notices(store).environmentObject(store) }
        .fullScreenCover(item:$store.preview) { moment in PhotoViewer(moment:moment).notices(store).environmentObject(store) }
        .fullScreenCover(item:$store.studio,onDismiss:{
            guard store.user != nil, !store.isDemo else { return }
            store.completed.remove("profile-preferences")
            Task { await store.restore(); await store.openTab(store.tab,force:store.tab == .friends || store.tab == .inbox) }
        }) { route in StudioPanel(route:route).notices(store) }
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
                    HStack(spacing:10) { Brand(); Spacer(minLength:0); AppearanceMenu(compact:true) }.padding(.top,14)
                    Spacer(minLength:18)
                    Image("postcards").resizable().scaledToFit().frame(maxWidth:390,maxHeight:min(336,max(170,g.size.height * 0.38)))
                        .background(RadialGradient(colors:[Color.purple.opacity(0.21),.clear],center:.center,startRadius:10,endRadius:204))
                        .offset(y:shown || reduced ? 0 : 9).scaleEffect(shown || reduced ? 1 : 0.95).accessibilityHidden(true)
                    Spacer(minLength:16)
                    VStack(spacing:10) {
                        (Text("Mỗi ngày,\n").foregroundColor(.pageText) + Text("gần nhau hơn.").foregroundColor(.gold))
                            .font(.system(.largeTitle,design:.rounded).weight(.black)).dynamicTypeSize(...DynamicTypeSize.accessibility2).multilineTextAlignment(.center).fixedSize(horizontal:false,vertical:true)
                        Text("Chia sẻ những điều nhỏ xíu trong ngày với hội bạn thân.").font(.body).foregroundColor(.muted)
                            .multilineTextAlignment(.center).frame(maxWidth:292).fixedSize(horizontal:false,vertical:true)
                    }
                    Spacer(minLength:26)
                    if !s.loginMessage.isEmpty {
                        Text(s.loginMessage).foregroundColor(.warningText).font(.footnote).multilineTextAlignment(.center).padding(.bottom,6)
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
                if !s.loginMessage.isEmpty { Text(s.loginMessage).foregroundColor(.warningText).font(.callout) }
                Button(action:submit) { if s.signingIn { ProgressView().tint(.onGold) } else { Text("Đăng nhập") } }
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
            if s.isDemo && s.tab != .profile {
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
                            case .notifications:
                                ScreenList(tab:.notifications) {
                                    Text("Thông báo").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
                                    PhotoActivity(standalone:true)
                                }
                            }
                        }.frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.top)
                            .opacity(tab == s.tab ? 1 : 0).allowsHitTesting(tab == s.tab).accessibilityHidden(tab != s.tab)
                    }
                }
            }
            HStack(spacing:0) {
                ForEach([MobileStore.Tab.home,.friends,.camera,.notifications,.profile],id:\.rawValue) { button($0) }
            }.padding(4).frame(maxWidth:640)
                .background(Color.profileSurface,in:Capsule()).overlay(Capsule().strokeBorder(Color.edge,lineWidth:1))
                .shadow(color:Color.black.opacity(0.09),radius:6,y:2).padding(.horizontal,6).padding(.vertical,5)
        }.onChange(of:s.tab) { visited.insert($0) }
            .onChange(of:s.draft == nil) { empty in
                // Retaking a cell clears the final image but keeps the other cells.
                if empty && editor.original != nil { editor.reset() }
            }
            .onChange(of:s.sessionNumber) { _ in editor.reset() }
            .task(id:s.tab) { await s.openTab(s.tab) }
            .animation(reduced ? nil : .easeOut(duration:0.17),value:s.tab)
    }
    func button(_ tab: MobileStore.Tab) -> some View {
        let current = s.tab == tab
        return Button {
            if current { NotificationCenter.default.post(name:.init("qmst.scroll"),object:tab.rawValue) }
            else { UISelectionFeedbackGenerator().selectionChanged(); s.tab = tab }
        } label: {
            VStack(spacing:tab == .camera ? 1 : 3) {
                if tab == .camera {
                    Image(systemName:"camera").font(.system(size:22,weight:.semibold)).foregroundColor(.onGold).frame(width:43,height:39)
                        .background(Color.sunFill,in:RoundedRectangle(cornerRadius:14,style:.continuous)).overlay(alignment:.topTrailing) {
                            if s.draft != nil || !editor.frames.isEmpty { Circle().fill(Color.onGold).frame(width:10,height:10) }
                        }
                } else {
                    Image(systemName:tab.symbol).font(.system(size:20,weight:.medium)).frame(height:25)
                        .overlay(alignment:.topTrailing) { if tab == .notifications && s.unread > 0 { Circle().fill(Color.gold).frame(width:9,height:9).offset(x:6,y:-2) } }
                }
                if !textSize.isAccessibilitySize {
                    Text(tab.title).font(.system(size:11,weight:current || tab == .camera ? .bold : .medium)).lineLimit(1)
                        .minimumScaleFactor(0.77).allowsTightening(true).foregroundColor(tab == .camera ? .pageText : (current ? .gold:.muted))
                }
            }.frame(maxWidth:.infinity,minHeight:textSize.isAccessibilitySize ? 48 : 56).foregroundColor(current ? .gold : .muted)
                .background(current && tab != .camera ? Color.gold.opacity(0.11) : Color.clear,in:Capsule()).contentShape(Rectangle())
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
