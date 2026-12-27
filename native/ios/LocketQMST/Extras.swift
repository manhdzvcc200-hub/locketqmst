import SwiftUI
import UIKit

enum ExtraPage: String, Identifiable, CaseIterable {
    case edit = "Chỉnh sửa hồ sơ", streak = "Chuỗi ngày đăng", rollcall = "Rollcall", activity = "Thông báo", schedule = "Lịch đăng ảnh"
    var id:String { rawValue }
    var icon:String {
        switch self {
        case .edit: return "person.crop.circle"
        case .streak: return "flame.fill"
        case .rollcall: return "calendar"
        case .activity: return "bell"
        case .schedule: return "clock"
        }
    }
}
struct ExtraScreen: View {
    let page:ExtraPage
    @EnvironmentObject var s:MobileStore
    @Environment(\.dismiss) private var dismiss
    @ViewBuilder var content:some View {
        switch page {
        case .edit: EditAccount()
        case .streak: StreakDetails()
        case .rollcall: WeeklyAlbum()
        case .activity: PhotoActivity()
        case .schedule: ScheduleList()
        }
    }
    var body:some View {
        NavigationView {
            ScrollView(showsIndicators:false) {
                content.frame(maxWidth:560).padding(18).frame(maxWidth:.infinity)
            }.background(Color.ink.ignoresSafeArea()).navigationTitle(page.rawValue).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement:.confirmationAction) { Button("Xong") { dismiss() }.disabled(s.writing) } }
        }.navigationViewStyle(.stack).tint(.gold).interactiveDismissDisabled(s.writing)
    }
}
struct EditAccount:View {
    @EnvironmentObject private var s:MobileStore
    @State private var original:Object?
    @State private var first = ""
    @State private var last = ""
    @State private var birth = ""
    @State private var problem = ""
    @State private var feedback = ""
    @State private var photo:UIImage?
    @State private var picker = false
    @State private var fetching = false
    private func load() async {
        guard let me = s.user, !fetching else { return }
        problem = ""; fetching = true; defer { fetching = false }
        do {
            let raw:Object
            if s.isDemo { raw = ["id":me.id,"firstName":me.name] }
            else { raw = try await s.request("profile").object("user") }
            guard raw.text("id") == me.id else { throw MobileFailure("Chưa đọc được hồ sơ.") }
            original = raw; first = raw.text("firstName"); last = raw.text("lastName"); birth = raw.text("birthdate")
        } catch { handle(error) }
    }
    private func handle(_ error:Error) {
        if (error as? MobileFailure)?.expired == true { s.handle(error) }
        else if !(error is CancellationError) { problem = error.localizedDescription }
    }
    private func save(avatar:Bool) async {
        guard !s.writing, let raw = original, let me = s.user, me.id == raw.text("id") else { return }
        problem = ""; feedback = ""; s.writing = true; defer {s.writing = false}
        do {
            var changes:Object = [:]
            if avatar {
                guard let photo = photo, !s.isDemo else { return }
                changes["image"] = try await Task.detached(priority:.userInitiated) { try ExportPhoto.avatar(photo) }.value
            } else {
                for (key,value) in ["firstName":first.clean,"lastName":last.clean,"birthdate":birth.clean] where value != raw.text(key) { changes[key] = value }
                if changes.isEmpty { feedback = "Hồ sơ đã được cập nhật."; return }
                guard (changes["firstName"] == nil || !first.clean.isEmpty), first.unicodeScalars.count<=100, last.unicodeScalars.count<=100 else {
                    throw MobileFailure("Nhập tên, tối đa 100 ký tự cho mỗi phần.")
                }
                if changes["birthdate"] != nil {
                    let df = DateFormatter(); df.dateFormat = "yyyy-MM-dd"; df.isLenient = false
                    guard let date = df.date(from:birth.clean), df.string(from:date) == birth.clean, date<=Date() else { throw MobileFailure("Ngày sinh cần có dạng năm-tháng-ngày và không ở tương lai.") }
                }
            }
            if s.isDemo {
                var copy = me; copy.name = (first.clean + " " + last.clean).clean; s.user = copy
                original = ["id":me.id,"firstName":first.clean,"lastName":last.clean]; feedback = "Đã lưu trong bản thử."; return
            }
            let result = try await s.request(avatar ? "locket/update-avatar":"profile",body:changes)
            let user = Person(result.object("user"))
            guard result.flag("updated"), me.id == user.id, !avatar || !user.avatar.isEmpty else { throw MobileFailure("Chưa xác nhận được thay đổi. Kiểm tra trước khi lưu lại.") }
            s.user = user; original = result.object("user"); photo = nil
            feedback = result.text("sessionWarning").nonempty ?? result.text("warning").nonempty ?? (avatar ? "Đã đổi ảnh đại diện.":"Đã lưu hồ sơ.")
        } catch { handle(error) }
    }
    var body:some View {
        VStack(spacing:16) {
            if fetching { ProgressView().tint(.gold) }
            if original != nil, let me = s.user {
                if let image = photo { Image(uiImage:image).resizable().scaledToFill().frame(width:100,height:100).clipShape(Circle()) }
                else { Avatar(person:me,size:100) }
                if !s.isDemo {
                    if photo == nil { Button("Chọn ảnh đại diện") { picker = true }.frame(minHeight:44) }
                    else { HStack(spacing:24) { Button("Bỏ chọn") { photo = nil }; Button("Lưu ảnh đại diện") { Task { await save(avatar:true) } } }.frame(minHeight:44) }
                }
                TextField("Tên",text:$first).textContentType(.givenName).fieldSkin()
                TextField("Họ",text:$last).textContentType(.familyName).fieldSkin()
                if !s.isDemo { TextField("Ngày sinh (YYYY-MM-DD)",text:$birth).keyboardType(.numbersAndPunctuation).fieldSkin() }
                Button(s.isDemo ? "Lưu trong bản thử":"Lưu hồ sơ") { Task { await save(avatar:false) } }.buttonStyle(Press(primary:true)).disabled(photo != nil).opacity(photo != nil ? 0.54 : 1)
                if s.writing { ProgressView().tint(.gold) }
                if !feedback.isEmpty { Text(feedback).foregroundColor(.gold) }
            }
            if !problem.isEmpty { Text(problem).foregroundColor(.warningText); if original == nil { Button("Thử lại") { Task { await load() } } } }
        }.disabled(s.writing).task { await load() }.sheet(isPresented:$picker) {
            PhotoPicker { image in
                picker = false
                if let value = image { photo = ExportPhoto.square(value,size:512); feedback = "" }
                else { problem = "Không mở được ảnh." }
            }
        }
    }
}
extension ExportPhoto {
    static func avatar(_ image:UIImage) throws -> String {
        let out = square(image,size:512)
        for quality:CGFloat in [0.92,0.82,0.70,0.57,0.45] {
            if let data = out.jpegData(compressionQuality:quality), data.count<150000 { return "data:image/jpeg;base64,"+data.base64EncodedString() }
        }
        throw MobileFailure("Ảnh chưa thể thu nhỏ. Thử ảnh khác nhé.")
    }
}
struct StreakDetails:View {
    @EnvironmentObject private var s:MobileStore
    @Environment(\.dismiss) private var dismiss
    private let milestones = [3,7,14,30,100,365]
    var body:some View {
        let target = milestones.first(where:{$0>s.streak}) ?? ((s.streak/365)+1)*365
        VStack(spacing:20) {
            Image(systemName:"flame.fill").font(.system(size:72)).foregroundColor(.gold).accessibilityHidden(true)
            Text("\(s.streak) ngày").font(.largeTitle.bold())
            Text(s.partialStreak ? "Chuỗi tạm tính từ phần lịch sử đã tải.":"Đăng mỗi ngày để giữ chuỗi của bạn.").foregroundColor(.muted).multilineTextAlignment(.center)
            ProgressView(value:Double(s.streak),total:Double(target)).tint(.gold)
            Text("Còn \(target-s.streak) ngày đến mốc \(target)").font(.headline)
            if let shields = s.shields { Text("Khiên bảo vệ còn lại trong tháng · \(shields)").font(.subheadline).foregroundColor(.muted) }
            LazyVGrid(columns:[GridItem(.adaptive(minimum:42),spacing:7)]) {
                ForEach(milestones,id:\.self) { days in
                    VStack(spacing:4) { Image(systemName:days<=s.streak ? "star.circle.fill":"lock.fill");Text(String(days)).font(.footnote.bold()) }.foregroundColor(days<=s.streak ? .gold:.muted)
                }
            }
            Button("Chụp khoảnh khắc") { dismiss(); s.tab = .camera }.buttonStyle(Press(primary:true))
            PairStreak()
        }.padding(.top,14)
    }
}
private struct PairStreak:View {
    @EnvironmentObject private var s:MobileStore
    @State private var confirm = false
    @State private var selected = ""
    var body:some View {
        VStack(spacing:12) {
            if !s.isDemo && s.profileAccess.valid() && (s.shields ?? 0) > 0 {
                Button("Bảo vệ ngày hôm qua") { confirm = true }.disabled(s.writing).frame(minHeight:44)
                    .confirmationDialog("Dùng một khiên?",isPresented:$confirm,titleVisibility:.visible) {
                        Button("Dùng khiên") { Task { await s.protectYesterday() } }
                        Button("Hủy",role:.cancel) {}
                    } message: { Text("QMST sẽ kiểm tra hôm qua có bị ngắt chuỗi hay không. Khiên chỉ áp dụng cho chuỗi cá nhân trên QMST.") }
            }
            Divider()
            Text("Chuỗi đôi").font(.headline)
            if let peer = s.friends.first(where:{ $0.id == selected }) ?? s.friends.first {
                Menu {
                    ForEach(s.friends) { person in Button(person.name) { selected = person.id } }
                } label: { Label(peer.name,systemImage:"chevron.down").frame(minHeight:44) }
                let count = pairedDays(s.history.items+s.feed.items,owner:s.user?.id ?? "",peer:peer.id)
                Text("\(count) ngày liên tiếp").font(.headline).foregroundColor(.gold)
                Text("Chỉ tính những ngày cả hai cùng đăng trong phần ảnh đã tải, theo giờ Việt Nam.").font(.subheadline).foregroundColor(.muted).multilineTextAlignment(.center)
                if s.feed.nextFeedPage != nil || s.history.cursor != nil {
                    Button("Tải thêm kỷ niệm") { Task {
                        if s.feed.nextFeedPage != nil { await s.load("feed",more:true) }
                        if s.history.cursor != nil { await s.load("history",more:true) }
                    } }.disabled(s.loading.contains("feed") || s.loading.contains("history")).frame(minHeight:44)
                }
            } else if s.completed.contains("friends") { Text("Chưa có bạn để tạo chuỗi đôi.").foregroundColor(.muted) }
            LoadState(key:"friends"); LoadState(key:"feed"); LoadState(key:"history")
        }.task { await s.load("friends"); await s.load("history"); await s.load("feed") }
    }
}
struct WeeklyAlbum:View {
    @EnvironmentObject private var s:MobileStore
    @State private var offset = 0
    @State private var photos = [Moment]()
    @State private var selected:Moment?
    @State private var problem = ""
    @State private var loading = true
    private var period:DateComponents {
        var calendar = Calendar(identifier:.iso8601); calendar.timeZone = TimeZone(identifier:"Asia/Ho_Chi_Minh") ?? .current
        let day = calendar.date(byAdding:.weekOfYear,value:-offset,to:Date()) ?? Date()
        return calendar.dateComponents([.weekOfYear,.yearForWeekOfYear],from:day)
    }
    private func load() async {
        let index = offset; loading = true; problem = ""; photos = []
        defer { if offset == index { loading = false } }
        if s.isDemo { photos = offset == 0 ? s.feed.items:[]; return }
        do {
            guard let year = period.yearForWeekOfYear, let week = period.weekOfYear else { throw MobileFailure("Chưa xác định được ngày.") }
            let result = try await s.request("rollcall",query:["week":String(week),"year":String(year)])
            guard index == offset else { return }
            var ids = Set<String>()
            photos = result.rows("posts").map {Moment($0)}.filter { !$0.id.isEmpty && ids.insert($0.id).inserted }
        } catch {
            if index == offset && !(error is CancellationError) { problem = error.localizedDescription; if (error as? MobileFailure)?.expired == true { s.handle(error) } }
        }
    }
    var body:some View {
        LazyVStack(spacing:16) {
            HStack {
                RoundAction(symbol:"chevron.left",label:"Tuần trước") { offset += 1 }.disabled(period.yearForWeekOfYear == 2020 && period.weekOfYear == 1)
                Spacer(); Text("Tuần \(period.weekOfYear ?? 1) · "+String(period.yearForWeekOfYear ?? 0)).font(.headline);Spacer()
                RoundAction(symbol:"chevron.right",label:"Tuần sau") { offset = max(0,offset-1) }.disabled(offset==0).opacity(offset==0 ? 0.45:1)
            }
            if loading { ProgressView().tint(.gold) }
            else if !problem.isEmpty { Text(problem).foregroundColor(.warningText);Button("Thử lại") { Task { await load() } }.frame(minHeight:44) }
            else if photos.isEmpty { EmptyPanel(icon:"calendar",title:"Chưa có ảnh",detail:"Tuần này chưa có ảnh trong Rollcall.") }
            ForEach(photos) { photo in
                VStack(alignment:.leading,spacing:12) {
                    PersonLine(person:s.person(photo.userId,fallback:photo.author),subtitle:photo.date.relative)
                    Button { selected = photo } label: {
                        Color.panel.aspectRatio(1,contentMode:.fit).overlay {Photo(moment:photo)}.clipShape(RoundedRectangle(cornerRadius:28))
                    }.buttonStyle(.plain)
                    if !photo.caption.isEmpty { Text(photo.caption) }
                }
            }
        }.task(id:offset) { await load() }.fullScreenCover(item:$selected) { moment in PhotoViewer(moment:moment).notices(s).environmentObject(s) }
    }
}

struct ActivityButton: View {
    let photo: Moment
    @EnvironmentObject private var s: MobileStore
    @State private var showing = false
    var body: some View {
        if photo.userId == s.user?.id {
            Button { showing = true } label: {
                HStack(spacing:10) {
                    Image(systemName:"eye").foregroundColor(.gold)
                    Text("Lượt xem và cảm xúc").font(.subheadline.bold())
                    Spacer()
                    Image(systemName:"chevron.right").font(.footnote).foregroundColor(.muted)
                }.padding(.horizontal,16).frame(minHeight:48).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
            }.buttonStyle(.plain)
            .sheet(isPresented:$showing) {
                NavigationView {
                    ScrollView {
                        LazyVStack(alignment:.leading,spacing:16) {
                            HStack(spacing:14) {
                                Photo(moment:photo).frame(width:76,height:76).clipShape(RoundedRectangle(cornerRadius:16))
                                VStack(alignment:.leading,spacing:6) {
                                    Text(photo.caption.nonempty ?? "Ảnh của bạn").font(.headline).lineLimit(3)
                                    Text(photo.date.relative).foregroundColor(.muted).font(.footnote)
                                }
                            }
                            ActivityDetails(photo:photo)
                        }.padding(18).frame(maxWidth:560)
                    }.background(Color.ink.ignoresSafeArea()).navigationTitle("Lượt xem và cảm xúc").navigationBarTitleDisplayMode(.inline)
                        .toolbar { ToolbarItem(placement:.confirmationAction) { Button("Xong") { showing = false } } }
                }.navigationViewStyle(.stack).foregroundColor(.pageText).tint(.gold).notices(s).environmentObject(s)
            }
        }
    }
}

private struct ActivityDetails: View {
    let photo: Moment
    @EnvironmentObject private var s: MobileStore
    @State private var report: MomentReport?
    @State private var problem = ""
    @State private var revision = 0
    private func load() async {
        guard !s.isDemo, !s.signingOut, let owner = s.user?.id, !owner.isEmpty, owner == photo.userId else { return }
        let session = s.sessionNumber
        report = nil; problem = ""
        do {
            let raw = try await s.request("moment-activity",query:["momentId":photo.id])
            guard !Task.isCancelled, session == s.sessionNumber, owner == s.user?.id else { return }
            guard let result = MomentReport(raw,photo:photo,owner:owner,canReadViewers:s.canReadViewers) else {
                throw MobileFailure("Chưa đọc được lượt xem và cảm xúc của ảnh này.")
            }
            report = result
        } catch {
            guard !Task.isCancelled, session == s.sessionNumber else { return }
            if (error as? MobileFailure)?.expired == true { s.handle(error) }
            else { problem = error.localizedDescription }
        }
    }
    var body: some View {
        VStack(alignment:.leading,spacing:14) {
            if s.isDemo { Text("Ảnh thử không có lượt xem thật.").foregroundColor(.muted) }
            else if photo.userId == s.user?.id && !s.signingOut {
                if let data = report {
                    viewers(data)
                    Divider()
                    reactions(data)
                } else if !problem.isEmpty { Text(problem).foregroundColor(.warningText) }
                else { ProgressView().tint(.gold).frame(maxWidth:.infinity) }
                if report != nil || !problem.isEmpty {
                    Button(problem.isEmpty ? "Cập nhật" : "Thử lại") { revision += 1 }.frame(minHeight:44)
                }
            }
        }.frame(maxWidth:.infinity,alignment:.leading)
        .task(id:revision) { await load() }
        .task { await s.load("friends") }
        .task(id:s.profileAccess) {
            guard let until = s.profileAccess.until, s.canReadViewers else { return }
            while until.timeIntervalSinceNow > 0 {
                let wait = min(86400,max(0,until.timeIntervalSinceNow))
                do { try await Task.sleep(nanoseconds:UInt64(wait * 1_000_000_000)) } catch { return }
            }
            if !Task.isCancelled { report = nil; revision += 1 }
        }
    }
    @ViewBuilder private func viewers(_ data: MomentReport) -> some View {
        Text("Người đã xem · \(data.count)").font(.headline)
        if s.canReadViewers, let people = data.viewers {
            ForEach(people.indices,id:\.self) { index in
                let entry = people[index]
                PersonLine(person:s.person(entry.person.id,fallback:entry.person),subtitle:entry.date.relative)
            }
            if data.count == 0 { Text("Chưa có ai xem ảnh này.").foregroundColor(.muted) }
            else if people.count < data.count { Text("Locket chưa trả đủ danh sách người xem.").foregroundColor(.muted) }
        } else {
            Label(s.canReadViewers ? "Locket chưa cho phép xem danh sách này." : "Danh sách người xem dành cho Gold.",systemImage:"lock").foregroundColor(.muted)
        }
    }
    @ViewBuilder private func reactions(_ data: MomentReport) -> some View {
        Text(data.warning == nil ? "Cảm xúc · \(data.reactions.count)" : "Cảm xúc").font(.headline)
        if let warning = data.warning { Text(warning).foregroundColor(.warningText) }
        else if data.reactions.isEmpty { Text("Chưa có ai thả cảm xúc.").foregroundColor(.muted) }
        ForEach(data.reactions.indices,id:\.self) { index in
            let entry = data.reactions[index]
            let viewer = s.canReadViewers ? data.viewers?.first(where:{ $0.person.id == entry.person.id })?.person : nil
            HStack {
                PersonLine(person:s.person(entry.person.id,fallback:viewer ?? entry.person),subtitle:entry.date.relative)
                Text(entry.emoji).font(.title2).lineLimit(1)
            }
        }
    }
}

struct PhotoActivity:View {
    var standalone = false
    @EnvironmentObject private var s:MobileStore
    @State private var current:Moment?
    var body:some View {
        LazyVStack(alignment:.leading,spacing:14) {
            if s.isDemo {
                NoticeCard(message:"Thông báo mẫu · Mở Cá nhân → Tiện ích → Story QMST để ghép và chia sẻ tối đa 4 ảnh.")
            } else if !s.banner.isEmpty { NoticeCard(message:s.banner) }
            Invites()
            Button {
                s.extra = nil
                s.tab = .inbox
            } label: {
                HStack(spacing:12) {
                    Image(systemName:"bubble.left.and.bubble.right").font(.system(size:22)).foregroundColor(.gold)
                    VStack(alignment:.leading,spacing:4) {
                        Text("Hộp thư").font(.headline)
                        let count = s.conversations.reduce(0) { $0 + $1.unread }
                        if count > 0 { Text("\(count) tin nhắn chưa đọc").font(.subheadline).foregroundColor(.muted) }
                    }
                    Spacer()
                    Image(systemName:"chevron.right").font(.system(size:17)).foregroundColor(.muted)
                }.padding(16).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
            }.buttonStyle(.plain).disabled(s.writing)
            LoadState(key:"conversations")
            Text("Lượt xem và cảm xúc").font(.title2.bold())
            Text("Chọn một ảnh của bạn để xem chi tiết.").foregroundColor(.muted)
            LoadState(key:"history")
            if s.history.loaded && s.history.items.isEmpty {EmptyPanel(icon:"photo",title:"Chưa có ảnh",detail:"Hãy chia sẻ khoảnh khắc đầu tiên.")}
            ScrollView(.horizontal,showsIndicators:false) {
                LazyHStack(spacing:10) {
                    ForEach(s.history.items) { photo in
                        Button { current = photo } label: {
                            Photo(moment:photo).frame(width:94,height:94).clipShape(RoundedRectangle(cornerRadius:18))
                                .overlay(RoundedRectangle(cornerRadius:18).stroke(current?.id == photo.id ? Color.gold:.clear,lineWidth:3))
                        }.buttonStyle(.plain)
                    }
                    if s.history.cursor != nil { RoundAction(symbol:"plus",label:"Tải ảnh cũ") {Task {await s.load("history",more:true)}} }
                }.padding(3)
            }.frame(height:102)
            if let photo = current, s.history.items.contains(where:{ $0.id == photo.id }) {
                ActivityDetails(photo:photo).id(photo.id)
            }
        }.task { if !standalone { await s.openTab(.notifications) } }
    }
}
struct ScheduleList: View {
    @EnvironmentObject private var s:MobileStore
    @State private var jobs = [Object]()
    @State private var problem = ""
    @State private var feedback = ""
    @State private var loading = false
    @State private var pending:String?
    func load() async {
        guard !loading else {return}; loading = true; problem = "";defer {loading = false}
        do {
            let data = try await s.request("scheduled-posts")
            jobs = data.rows("jobs")
            if !data.flag("available") { problem = "Máy chủ chưa bật hẹn giờ đăng." }
        } catch {handle(error)}
    }
    func handle(_ error:Error) {
        if (error as? MobileFailure)?.expired == true {s.handle(error)} else if !(error is CancellationError) { problem = error.localizedDescription }
    }
    func cancel(_ id:String) async {
        guard !s.writing, let uuid = UUID(uuidString:id) else {return}
        s.writing = true;defer {s.writing = false};feedback = ""
        do {
            let raw = try await s.request("scheduled-posts/"+uuid.uuidString.lowercased()+"/cancel",body:[:])
            guard raw.flag("cancelled") else {throw MobileFailure("Chưa xác nhận hủy lịch.")}
            feedback = "Đã hủy lịch đăng."; await load()
        } catch {handle(error)}
    }
    func dateLabel(_ raw:String) -> String {
        let iso = ISO8601DateFormatter();iso.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
        guard let date = iso.date(from:raw) ?? ISO8601DateFormatter().date(from:raw) else {return "Lịch đăng"}
        let formatter = DateFormatter();formatter.dateFormat = "HH:mm · dd/MM/yyyy";return formatter.string(from:date)
    }
    func label(_ status:String) -> String {
        ["pending":"Đang chờ","publishing":"Đang đăng","cancelled":"Đã hủy","failed":"Không thành công","published":"Đã đăng"][status] ?? "Chưa xác nhận, hãy kiểm tra trước khi đăng lại."
    }
    var body:some View {
        LazyVStack(spacing:14) {
            if loading || s.writing {ProgressView().tint(.gold)}
            if !problem.isEmpty {Text(problem).foregroundColor(.warningText)}
            if !feedback.isEmpty {Text(feedback).foregroundColor(.gold)}
            if !loading && problem.isEmpty && jobs.isEmpty {EmptyPanel(icon:"clock",title:"Chưa hẹn giờ",detail:"Bạn có thể chọn thời gian ở màn hình người nhận.")}
            ForEach(jobs.indices,id:\.self) { index in
                let job = jobs[index]
                HStack {
                    VStack(alignment:.leading,spacing:6) {
                        Text(dateLabel(job.text("scheduledAt"))).font(.headline)
                        Text(label(job.text("status"))).font(.subheadline).foregroundColor(.muted)
                        if !job.text("error").isEmpty {Text(job.text("error")).foregroundColor(.warningText)}
                    }
                    Spacer()
                    if job.text("status") == "pending" { Button("Hủy lịch",role:.destructive) { pending = job.text("id") }.frame(minHeight:44) }
                }.padding(16).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
            }
            Button("Làm mới") {Task {await load()}}.frame(minHeight:44)
        }.disabled(s.writing || loading).task {await load()}
        .confirmationDialog("Hủy lịch này?",isPresented:Binding(get:{pending != nil},set:{ if !$0 {pending = nil} }),titleVisibility:.visible,presenting:pending) { id in
            Button("Hủy lịch",role:.destructive) {Task {await cancel(id)}};Button("Quay lại",role:.cancel) {}
        }
    }
}
