import SwiftUI

struct PersonLine: View {
    let person: Person
    var subtitle: String = ""
    var body: some View {
        HStack(spacing:12) {
            Avatar(person:person,size:48)
            VStack(alignment:.leading,spacing:4) {
                Text(person.name).font(.headline).foregroundColor(.pageText).lineLimit(2)
                if !subtitle.isEmpty || !person.username.isEmpty {
                    Text(subtitle.nonempty ?? ("@" + person.username)).font(.subheadline).foregroundColor(.muted).lineLimit(2)
                }
            }
            Spacer(minLength:2)
        }.contentShape(Rectangle())
    }
}
struct Contacts: View {
    @EnvironmentObject var s: MobileStore
    @State private var search = ""
    @State private var problem = ""
    @State private var result: Person?
    @State private var searching = false
    @State private var invited = false
    var matches: [Person] {
        let term = search.clean.replacingOccurrences(of:"@",with:"")
        return s.friends.filter { term.isEmpty || $0.name.localizedStandardContains(term) || $0.username.localizedStandardContains(term) }
    }
    func lookup() {
        guard !searching, !s.isDemo else { return }
        let term = search.clean
        problem = ""; result = nil; invited = false; searching = true
        Task {
            defer { searching = false }
            do {
                let raw = try await s.request("friend-search",query:["username":term.trimmingCharacters(in:CharacterSet(charactersIn:"@"))])
                if term != search.clean { return }
                let person = Person(raw.object("user"))
                if person.id.isEmpty { problem = "Chưa tìm thấy người này." } else if person.id == s.user?.id { problem = "Đây là tài khoản của bạn." } else { result = person }
            } catch { if term == search.clean { problem = error.localizedDescription; if (error as? MobileFailure)?.expired == true { s.handle(error) } } }
        }
    }
    var body: some View {
        ScreenList(tab:.friends) {
            Text("Bạn bè").font(.largeTitle.bold())
            HStack {
                Image(systemName:"magnifyingglass").foregroundColor(.muted)
                TextField("Tên hoặc @username",text:$search).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.search)
                    .onChange(of:search) { _ in result = nil; problem = ""; invited = false }.onSubmit { if !search.clean.isEmpty { lookup() } }
                if !search.isEmpty { Button { search = "" } label: { Image(systemName:"xmark.circle.fill").frame(width:44,height:44) }.accessibilityLabel("Xóa từ khóa") }
            }.fieldSkin()
            if !search.clean.isEmpty && !s.isDemo {
                Button { lookup() } label: { Label(searching ? "Đang tìm…":"Tìm trên Locket",systemImage:"person.badge.plus").frame(minHeight:44) }.disabled(searching)
            }
            if !problem.isEmpty { Text(problem).foregroundColor(.warningText).font(.callout) }
            if let p = result, !s.friends.contains(where:{$0.id == p.id}) {
                HStack { PersonLine(person:p); Button(invited ? "Đã mời":"Kết bạn") { Task {
                    do { try await s.friendAction(p.id,action:"request"); invited = true } catch { s.handle(error) }
                } }.frame(minHeight:46).disabled(s.writing || invited) }
            }
            if search.isEmpty { Invites() }
            Text("Bạn của bạn · \(matches.count)").font(.headline).padding(.top,6)
            LoadState(key:"friends")
            if matches.isEmpty && s.completed.contains("friends") {
                EmptyPanel(icon:"person.2",title:search.isEmpty ? "Chưa có bạn bè":"Không có kết quả",detail:search.isEmpty ? "Tìm một người bạn bằng tên đăng nhập.":"Thử tên hoặc tên đăng nhập khác nhé.")
            }
            ForEach(matches) { p in
                HStack(spacing:10) {
                    NavigationFriend(person:p)
                    RoundAction(symbol:"bubble.left",label:"Nhắn tin với " + p.name) { s.openChat(p) }
                }.padding(.vertical,3)
            }
        }
    }
}
struct NavigationFriend: View {
    var person: Person
    @State var open = false
    @EnvironmentObject var s: MobileStore
    var body: some View {
        Button { open = true } label: { PersonLine(person:person) }.buttonStyle(.plain)
            .sheet(isPresented:$open) { FriendHistory(person:person).notices(s).environmentObject(s) }
    }
}
struct FriendHistory: View {
    var person: Person
    @EnvironmentObject var s: MobileStore
    @Environment(\.dismiss) var dismiss
    @State private var page = PageData()
    @State private var error = ""
    @State private var loading = false
    @State private var focus: Moment?
    func load() async {
        guard !loading else { return }; loading = true; error = ""; defer { loading = false }
        if s.isDemo { page = PageData(items:s.feed.items.filter { $0.userId == person.id },loaded:true); return }
        do {
            var query = ["userId":person.id,"limit":"18"]; query["cursor"] = page.cursor
            let raw = try await s.request("history",query:query)
            try page.apply(raw,more:page.cursor != nil,authorID:person.id)
        } catch let problem { error = problem.localizedDescription; if (problem as? MobileFailure)?.expired == true { s.handle(problem) } }
    }
    var body: some View {
        NavigationView {
            ScrollView(showsIndicators:false) {
                VStack(spacing:18) {
                    Avatar(person:person,size:86); Text(person.name).font(.title2.bold())
                    if !person.username.isEmpty { Text("@" + person.username).foregroundColor(.muted) }
                    if !error.isEmpty { Text(error).foregroundColor(.warningText); Button("Thử lại") { Task { await load() } } }
                    if page.loaded && page.items.isEmpty { Text("Chưa có ảnh được chia sẻ.").foregroundColor(.muted) }
                    LazyVGrid(columns:[GridItem(.adaptive(minimum:90),spacing:6)],spacing:6) {
                        ForEach(page.items) { item in Button { focus = item } label: { Color.panel.aspectRatio(1,contentMode:.fit).overlay { Photo(moment:item) }.clipShape(RoundedRectangle(cornerRadius:15)) }.buttonStyle(.plain) }
                    }
                    if loading { ProgressView() } else if page.cursor != nil { Button("Xem thêm") { Task { await load() } }.buttonStyle(Press()) }
                }.padding(18)
            }.navigationBarTitleDisplayMode(.inline).toolbar { ToolbarItem(placement:.confirmationAction) { Button("Xong") { dismiss() } } }
        }.navigationViewStyle(.stack).task { await load() }.fullScreenCover(item:$focus) { m in PhotoViewer(moment:m).notices(s).environmentObject(s) }
    }
}
struct Invites: View {
    @EnvironmentObject var s: MobileStore
    var body: some View {
        LoadState(key:"friend-requests")
        if !s.requests.isEmpty {
            Text("Lời mời · \(s.requests.count)").font(.headline)
            ForEach(s.requests) { p in
                HStack { PersonLine(person:p); Button("Đồng ý") { Task {
                    do { try await s.friendAction(p.id,action:"accept"); s.notice("Đã kết bạn với " + p.name) } catch { s.handle(error) }
                } }.disabled(s.writing).frame(minHeight:44) }
            }
        }
    }
}
struct Inbox: View {
    @EnvironmentObject var s: MobileStore
    var body: some View {
        ScreenList(tab:.inbox) {
            HStack { Text("Hộp thư").font(.largeTitle.bold()); Spacer(); RoundAction(symbol:"square.and.pencil",label:"Tin nhắn mới") { s.tab = .friends } }
            Invites()
            Text("Tin nhắn").font(.headline).padding(.top,8)
            LoadState(key:"conversations")
            if s.conversations.isEmpty && s.completed.contains("conversations") { EmptyPanel(icon:"bubble.left.and.bubble.right", title:"Chưa có tin nhắn", detail:"Mở Bạn bè để bắt đầu trò chuyện.") }
            ForEach(s.conversations) { thread in
                let peer = (thread.group || thread.peer.isEmpty) ? Person(["name":"Nhóm trò chuyện"]) : s.person(thread.peer)
                Button {
                    s.openChat(peer,id:thread.id)
                } label: {
                    HStack { PersonLine(person:peer,subtitle:thread.text.nonempty ?? "Khoảnh khắc")
                        VStack(alignment:.trailing) { Text(thread.date.relative).font(.caption).foregroundColor(.muted)
                            if thread.unread > 0 { Text(String(thread.unread)).foregroundColor(.onGold).font(.footnote.bold()).padding(5).background(Color.sunFill,in:Capsule()) }
                        }
                    }.padding(.vertical,4)
                }.buttonStyle(.plain)
            }
            if !s.isDemo { Button { s.extra = .activity } label: { Label("Tất cả hoạt động",systemImage:"bell").frame(minHeight:48) } }
        }
    }
}
struct Conversation: View {
    let route: ChatRoute
    @EnvironmentObject var s: MobileStore
    @Environment(\.dismiss) private var dismiss
    @State private var messages = [ChatLine]()
    @State private var thread: String?
    @State private var cursor: String?
    @State private var reply: Moment?
    @State private var text = ""
    @State private var warning = ""
    @State private var busy = false
    @State private var sending = false
    @State private var initialized = false
    @State private var scrollTag = 0
    func load(more: Bool = false) async {
        guard !busy, !sending else { return }; busy = true; warning = ""; defer { busy = false }
        if !initialized { thread = route.conversationId; reply = route.reply; initialized = true }
        if s.isDemo {
            messages = s.demoMessages[route.peer.id] ?? []; scrollTag += 1; return
        }
        do {
            if thread == nil {
                await s.load("conversations")
                if let problem = s.errors["conversations"] { warning = problem; return }
                thread = s.conversations.first { $0.peer == route.peer.id }?.id
            }
            guard let id = thread else { return }
            var query = ["conversationId":id]; if more { query["cursor"] = cursor }
            let raw = try await s.request("messages",query:query)
            guard raw.text("conversationId") == id, raw["messages"] is [Object] else { throw MobileFailure("Chưa đọc được hội thoại.") }
            let page = raw.rows("messages").map { ChatLine($0) }
            let ids = Set(messages.map(\.id)); messages = more ? page.filter { !ids.contains($0.id) } + messages : page
            cursor = raw.flag("hasMore") && (!more || raw.text("cursor") != cursor) ? raw.text("cursor").nonempty : nil
            if !more { scrollTag += 1 }
        } catch { warning = error.localizedDescription; if (error as? MobileFailure)?.expired == true { s.handle(error) } }
    }
    func send() async {
        let value = text.clean
        guard !sending, !busy, !value.isEmpty, !route.peer.id.isEmpty else { return }
        guard value.unicodeScalars.count <= 4000 else { warning = "Tin nhắn tối đa 4.000 ký tự."; return }
        sending = true; warning = ""; defer { sending = false }
        do {
            if s.isDemo {
                messages.append(ChatLine(["text":value],sent:true))
                s.demoMessages[route.peer.id] = messages
                let key = thread ?? "demo-"+route.peer.id
                s.conversations.removeAll { $0.id == key }
                s.conversations.insert(ContactThread(["id":key,"peerId":route.peer.id,"lastMessage":value,"updatedAt":ISO8601DateFormatter().string(from:Date())]),at:0)
            }
            else {
                var body:Object = ["receiverId":route.peer.id,"text":value]; body["momentId"] = reply?.id
                let result = try await s.request("message",body:body)
                guard result.flag("sent"), !result.text("conversationId").isEmpty else { throw MobileFailure("Chưa nhận xác nhận. Kiểm tra trước khi gửi lại.") }
                thread = result.text("conversationId"); messages.append(ChatLine(result.object("message"),sent:true))
                s.completed.remove("conversations"); Task { await s.load("conversations",force:true) }
            }
            text = ""; reply = nil; scrollTag += 1
        } catch { warning = error.localizedDescription; if (error as? MobileFailure)?.expired == true { s.handle(error) } }
    }
    var body: some View {
        VStack(spacing:12) {
            HStack(spacing:12) {
                RoundAction(symbol:"chevron.left",label:"Quay lại") { dismiss() }.disabled(sending)
                Avatar(person:route.peer,size:40); Text(route.peer.name).font(.headline); Spacer()
                RoundAction(symbol:"arrow.clockwise",label:"Tải lại tin nhắn") { Task { await load() } }.disabled(busy || sending || s.isDemo)
            }.padding(.horizontal,16).padding(.top,16)
            if s.isDemo { Text("Tin nhắn thử chỉ ở trên máy").font(.caption).foregroundColor(.gold) }
            ScrollViewReader { proxy in
                ScrollView(showsIndicators:false) {
                    LazyVStack(spacing:8) {
                        if busy { ProgressView().tint(.gold) }
                        if cursor != nil { Button("Tin cũ hơn") { Task { await load(more:true) } }.frame(minHeight:44) }
                        ForEach(messages) { m in
                            HStack {
                                if m.isMe { Spacer(minLength:42) }
                                Text(m.text.nonempty ?? "Khoảnh khắc").foregroundColor(m.isMe ? .onGold:.pageText).padding(.horizontal,16).padding(.vertical,12)
                                    .background(m.isMe ? Color.sunFill:Color.panel,in:RoundedRectangle(cornerRadius:21,style:.continuous)).textSelection(.enabled)
                                if !m.isMe { Spacer(minLength:42) }
                            }
                        }
                        Color.clear.frame(height:1).id("bottom")
                    }.padding(.horizontal,16)
                }.onChange(of:scrollTag) { _ in proxy.scrollTo("bottom",anchor:.bottom) }
            }
            if let m = reply {
                HStack { Photo(moment:m).frame(width:44,height:44).clipShape(RoundedRectangle(cornerRadius:10)); Text("Trả lời khoảnh khắc").font(.footnote); Spacer()
                    RoundAction(symbol:"xmark",label:"Bỏ trả lời ảnh") { reply = nil } }.padding(.horizontal)
            }
            if !warning.isEmpty { Text(warning).foregroundColor(.warningText).font(.footnote).padding(.horizontal) }
            if route.peer.id.isEmpty {
                Text("LocketQMST hiện chỉ hỗ trợ đọc tin nhắn nhóm.").font(.footnote).foregroundColor(.muted).padding()
            } else { HStack {
                TextField("Nhắn gì đó…",text:$text).fieldSkin().submitLabel(.send).onSubmit { Task { await send() } }.disabled(sending)
                Button { Task { await send() } } label: {
                    Image(systemName:"arrow.up").font(.title3.bold()).frame(width:48,height:48).foregroundColor(.onGold).background(Color.sunFill,in:Circle())
                }.disabled(text.clean.isEmpty || sending || busy).opacity(text.clean.isEmpty || sending ? 0.5 : 1).accessibilityLabel("Gửi tin nhắn")
            }.padding(.horizontal,16).padding(.bottom,12) }
        }.background(Color.ink.ignoresSafeArea()).tint(.gold).task { await load() }.interactiveDismissDisabled(sending)
    }
}
