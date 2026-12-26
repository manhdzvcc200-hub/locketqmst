import SwiftUI

struct ProfileScreen: View {
    @EnvironmentObject private var s:MobileStore
    @State private var tools = false
    @State private var settings = false
    @State private var signOut = false
    @State private var visits = false
    @State private var recapDemo = false
    @State private var story:StoryEditor.Owner?
    @State private var filter:AlbumFilter = .all
    @State private var album = ProfileAlbum([],owner:"")
    @State private var selectedDay:String?
    private var enabled:Bool { s.isDemo || s.profileAccess.valid() }
    private var pins:[String] { enabled ? s.savedPins : [] }
    private var day:String? {
        if let selected = selectedDay, album.days.contains(selected) { return selected }
        return album.days.first
    }
    private var count:String { s.history.loaded ? "\(s.history.items.count)" + (s.history.cursor == nil ? "" : "+") : "—" }
    private func openStory() {
        guard let me = s.user, !s.signingOut else { return }
        story = StoryEditor.Owner(id:me.id,session:s.sessionNumber)
    }
    private func rebuildAlbum() { album = ProfileAlbum(s.history.items,owner:s.user?.id ?? "") }
    private func openRecap() {
        if s.isDemo { recapDemo = true } else { s.studio = StudioRoute(id:"recap") }
    }
    private func openTools(_ forSettings:Bool) { settings = forSettings; tools = true }
    var body:some View {
        ScreenList(tab:.profile) {
            ProfileHeader(openTools:openTools)
            if let me = s.user {
                ProfileCard(me:me,count:count,badge:s.isDemo || (enabled && s.showBadge),
                            openVisits:{ visits = true },openRecap:openRecap,openTools:openTools)
            }
            AlbumControls(count:count,pinned:pins.count,days:album.days,day:day,filter:$filter,selectedDay:$selectedDay)
                .id("profile-filters")
            gallery
            Button { openStory() } label: {
                HStack(spacing:12) {
                    Image(systemName:"rectangle.portrait.on.rectangle.portrait.angled").font(.title2).foregroundColor(.gold).accessibilityHidden(true)
                    VStack(alignment:.leading,spacing:4) {
                        Text("Story QMST").font(.headline)
                        Text("Ghép tối đa 4 ảnh thành một story").font(.subheadline).foregroundColor(.muted)
                    }
                    Spacer()
                    Image(systemName:"chevron.right").foregroundColor(.muted).accessibilityHidden(true)
                }.padding(17).background(Color.panel,in:RoundedRectangle(cornerRadius:18))
            }.buttonStyle(.plain).disabled(s.signingOut)
            Button(s.isDemo ? "Rời bản thử":"Đăng xuất") { signOut = true }.frame(maxWidth:.infinity,minHeight:52)
                .foregroundColor(.berry).disabled(s.writing || s.signingOut)
        }
        .onAppear { rebuildAlbum() }
        .onChange(of:s.history.items) { _ in rebuildAlbum() }
        .task(id:s.profileAccess) {
            guard !s.isDemo, let until = s.profileAccess.until else { return }
            while !Task.isCancelled && until.timeIntervalSinceNow > 0 {
                let wait = min(86400,max(0,until.timeIntervalSinceNow))
                do { try await Task.sleep(nanoseconds:UInt64(wait * 1_000_000_000)) } catch { return }
            }
            if !Task.isCancelled && !s.profileAccess.valid() { s.clearGoldProfile() }
        }
        .sheet(isPresented:$tools) { Tools(settings:settings).notices(s).environmentObject(s) }
        .sheet(isPresented:$visits) { ProfileVisitors().notices(s).environmentObject(s) }
        #if DEBUG && targetEnvironment(simulator)
        .onAppear {
            guard s.isDemo else { return }
            switch ProcessInfo.processInfo.environment["QMST_SCREEN"] {
            case "story": openStory()
            case "visits": visits = true
            case "profile-tools": openTools(false)
            case "pinned": filter = .pinned
            case "byday": filter = .date
            default: break
            }
        }
        #endif
        .fullScreenCover(item:$story) { owner in StoryEditor(owner:owner).notices(s).environmentObject(s) }
        .confirmationDialog(s.isDemo ? "Rời bản thử? Ảnh thử sẽ được xóa khỏi bộ nhớ.":"Đăng xuất trên máy này?",isPresented:$signOut,titleVisibility:.visible) {
            Button(s.isDemo ? "Rời bản thử":"Đăng xuất",role:.destructive) { Task { await s.signOut() } }; Button("Hủy", role:.cancel) {}
        }
        .alert("QMST Recap",isPresented:$recapDemo) {
            Button("Tạo Story") { openStory() }; Button("Đóng",role:.cancel) {}
        } message: { Text("Đăng nhập để ghép kỷ niệm thành video. Bạn cũng có thể tạo Story bằng ảnh mẫu ngay trên máy.") }
    }

    @ViewBuilder private var gallery:some View {
        let photos = album.visible(filter,pins:pins,day:day)
        let missing = album.missing(pins)
        if filter == .pinned {
            Text(enabled ? "Ghim tối đa 4 ảnh trên thiết bị này." : "Ghim ảnh dành cho thành viên Gold.").foregroundColor(.muted).font(.subheadline)
            if !missing.isEmpty && s.history.loaded {
                if s.history.cursor != nil {
                    Text("Một số ảnh ghim ở trang sau. Chọn Xem thêm ảnh để tìm tiếp.").foregroundColor(.muted).font(.subheadline)
                } else {
                    Button("Bỏ ghim ảnh không còn trong hồ sơ") { s.setPins(pins.filter { !missing.contains($0) },owner:s.user?.id ?? "") }.frame(minHeight:44)
                }
            }
        }
        if !photos.isEmpty {
            LazyVGrid(columns:Array(repeating:GridItem(.flexible(),spacing:7),count:3),spacing:7) {
                ForEach(photos) { moment in
                    AlbumTile(moment:moment,pinned:pins.contains(moment.id),canPin:enabled)
                }
            }
        } else if s.history.loaded && !s.loading.contains("history") && s.errors["history"] == nil {
            if filter == .all { EmptyPanel(icon:"photo",title:"Chưa có ảnh",detail:"Những khoảnh khắc bạn đăng sẽ xuất hiện ở đây.") }
            if filter == .pinned && enabled && pins.isEmpty { EmptyPanel(icon:"pin",title:"Chưa ghim ảnh",detail:"Chạm vào ghim ở góc ảnh trong mục Tất cả.") }
            if filter == .date { EmptyPanel(icon:"calendar",title:"Chưa có ngày để chọn",detail:"Ảnh có ngày đăng sẽ xuất hiện ở đây.") }
        }
        LoadState(key:"history")
        if s.history.cursor != nil && !s.loading.contains("history") && (filter != .pinned || !missing.isEmpty) {
            Button("Xem thêm ảnh") { Task { await s.load("history",more:true) } }.buttonStyle(Press())
        }
    }
}

private struct ProfileHeader:View {
    @EnvironmentObject private var s:MobileStore
    let openTools:(Bool)->Void
    var body:some View {
        VStack(alignment:.leading,spacing:0) {
            HStack(spacing:7) {
                Brand(); Spacer(minLength:0)
                circle("bubble.left","Hộp thư",.muted) { s.tab = .inbox }
                    .overlay(alignment:.topTrailing) {
                        if s.conversations.contains(where:{$0.unread > 0}) { Circle().fill(Color.gold).frame(width:10,height:10).padding(4).allowsHitTesting(false) }
                    }
                circle("ellipsis","Mở thêm công cụ",.muted) { openTools(false) }
            }
            Divider().padding(.top,8).padding(.bottom,12)
            HStack(spacing:4) {
                VStack(alignment:.leading,spacing:5) {
                    Text(s.isDemo ? "TÀI KHOẢN LOCKET · BẢN THỬ" : "TÀI KHOẢN LOCKET").font(.caption2.bold()).tracking(1.4).foregroundColor(.gold)
                    Text("Locket của bạn").font(.title.bold()).tracking(-0.8).accessibilityAddTraits(.isHeader)
                }
                Spacer(minLength:0)
                circle("gearshape","Cài đặt và giao diện",.gold) { openTools(true) }
            }
            Text("Hồ sơ, ảnh đại diện và hoạt động của bạn.").font(.subheadline).foregroundColor(.muted).padding(.top,5).padding(.bottom,4)
        }
    }
    private func circle(_ name:String,_ label:String,_ color:Color,action:@escaping ()->Void) -> some View {
        Button(action:action) {
            Image(systemName:name).font(.system(size:19,weight:.medium)).foregroundColor(color).frame(width:46,height:46)
                .background(Color.profileSurface,in:Circle()).overlay(Circle().strokeBorder(Color.edge,lineWidth:1))
        }.buttonStyle(.plain).accessibilityLabel(Text(label))
    }
}

private struct GoldHeart:View {
    let size:CGFloat
    var body:some View {
        Image(systemName:"heart.fill").font(.system(size:size*0.52,weight:.semibold)).foregroundColor(.onGold)
            .frame(width:size,height:size).background(Color.sunFill,in:Circle())
            .overlay(Circle().strokeBorder(Color.onGold,lineWidth:size > 24 ? 3 : 1.5)).accessibilityHidden(true)
    }
}

private struct ProfileCard:View {
    let me:Person
    let count:String
    let badge:Bool
    let openVisits:()->Void
    let openRecap:()->Void
    let openTools:(Bool)->Void
    @EnvironmentObject private var s:MobileStore
    @Environment(\.dynamicTypeSize) private var textSize
    private var visitsLabel:String { "Ai đã xem hồ sơ" + (s.profileVisits.map { " (\($0.count))" } ?? "") }
    var body:some View {
        VStack(spacing:0) {
            identity
            ProfileStats(count:count).padding(.vertical,12)
            VStack(spacing:8) {
                ProfileAction(visitsLabel,icon:"eye",accent:true,action:openVisits)
                ProfileAction("Chỉnh sửa hồ sơ",icon:"pencil") { s.extra = .edit }
                LazyVGrid(columns:Array(repeating:GridItem(.flexible(),spacing:8),count:textSize >= .xLarge ? 2 : 4),spacing:8) {
                    ProfileAction("Recap",icon:"video",accent:true,small:true,action:openRecap)
                    ProfileAction("Chuỗi",icon:"flame",small:true) { s.extra = .streak }
                    ProfileAction("Cài đặt",icon:"slider.horizontal.3",small:true) { openTools(true) }
                    ProfileAction("Tiện ích",icon:"sparkles",small:true) { openTools(false) }
                }
            }
        }.padding(15).frame(maxWidth:.infinity)
            .background(Color.profileSurface,in:RoundedRectangle(cornerRadius:22,style:.continuous))
            .overlay(RoundedRectangle(cornerRadius:22,style:.continuous).strokeBorder(Color.edge,lineWidth:1))
    }
    private var identity:some View {
        VStack(spacing:0) {
            Button { s.extra = .edit } label: {
                Avatar(person:me,size:83).frame(width:94,height:94).overlay(Circle().strokeBorder(Color.sunFill,lineWidth:3))
                    .overlay(alignment:.bottomTrailing) { if badge { GoldHeart(size:29) } }
            }.buttonStyle(.plain).accessibilityLabel("Chỉnh sửa ảnh đại diện")
            HStack(spacing:7) {
                Text(me.name).font(.title2.bold()).lineLimit(3).multilineTextAlignment(.center)
                if badge { GoldHeart(size:22) }
            }.padding(.top,10)
            if !me.username.isEmpty {
                Text(me.username.hasPrefix("@") ? me.username : "@"+me.username).font(.subheadline).lineLimit(2)
                    .foregroundColor(.muted).multilineTextAlignment(.center).padding(.top,3)
            }
            if badge {
                HStack(spacing:6) {
                    GoldHeart(size:18)
                    Text("Locket Gold Member").font(.caption.bold()).foregroundColor(.gold)
                }.padding(.horizontal,10).padding(.vertical,4).overlay(Capsule().strokeBorder(Color.gold.opacity(0.33),lineWidth:1)).padding(.top,6)
            }
        }
    }
}

private struct ProfileStats:View {
    let count:String
    @EnvironmentObject private var s:MobileStore
    @Environment(\.dynamicTypeSize) private var textSize
    private let labels = ["Khoảnh khắc","Bạn bè","Chuỗi","Khiên"]
    private var values:[String] {
        let friends = s.completed.contains("friends") ? String(s.friends.count) : "—"
        let streak = s.isDemo || s.shields != nil || s.streak > 0 || s.history.loaded ? "\(s.streak)" + (s.partialStreak ? "+" : "") + " ngày" : "—"
        return [count,friends,streak,s.shields.map { String($0) } ?? "—"]
    }
    var body:some View {
        if textSize >= .xLarge {
            VStack(spacing:8) { row([0,1]); row([2,3]) }
        } else { row([0,1,2,3]) }
    }
    private func row(_ indices:[Int]) -> some View {
        HStack(spacing:0) {
            ForEach(indices,id:\.self) { index in
                if index != indices.first { Rectangle().fill(Color.edge).frame(width:1,height:42) }
                if index == 0 { stat(index) }
                else { Button { if index == 1 { s.tab = .friends } else { s.extra = .streak } } label: { stat(index) }.buttonStyle(.plain) }
            }
        }.frame(maxWidth:.infinity)
    }
    private func stat(_ index:Int) -> some View {
        VStack(spacing:4) {
            Text(values[index]).font(.headline).monospacedDigit().foregroundColor(.pageText)
            Text(labels[index]).font(.caption).foregroundColor(.muted)
        }.multilineTextAlignment(.center).lineLimit(textSize.isAccessibilitySize ? 3 : 1).minimumScaleFactor(0.78)
            .frame(maxWidth:.infinity,minHeight:44).contentShape(Rectangle()).accessibilityElement(children:.combine)
    }
}

private struct ProfileAction:View {
    let title:String
    let icon:String
    let accent:Bool
    let small:Bool
    let action:()->Void
    init(_ title:String,icon:String,accent:Bool = false,small:Bool = false,action:@escaping ()->Void) {
        self.title = title; self.icon = icon; self.accent = accent; self.small = small; self.action = action
    }
    var body:some View {
        Button(action:action) {
            Group {
                if small {
                    VStack(spacing:5) {
                        Image(systemName:icon).font(.system(size:16,weight:.medium)).foregroundColor(.gold)
                        Text(title).font(.footnote.weight(.semibold)).minimumScaleFactor(0.86)
                    }
                } else {
                    HStack(spacing:8) {
                        Image(systemName:icon).font(.system(size:17,weight:.medium)).foregroundColor(.gold)
                        Text(title).font(.subheadline.weight(.semibold))
                    }
                }
            }.multilineTextAlignment(.center).foregroundColor(accent ? .gold : .pageText)
                .padding(.vertical,7).padding(.horizontal,small ? 2 : 10).frame(maxWidth:.infinity,minHeight:small ? 56 : 48)
                .background(accent ? Color.profileTint : .profileControl,in:RoundedRectangle(cornerRadius:14))
                .overlay(RoundedRectangle(cornerRadius:14).strokeBorder(accent ? Color.gold.opacity(0.33) : Color.edge,lineWidth:1))
        }.buttonStyle(.plain)
    }
}

private struct AlbumControls:View {
    let count:String
    let pinned:Int
    let days:[String]
    let day:String?
    @Binding var filter:AlbumFilter
    @Binding var selectedDay:String?
    var body:some View {
        VStack(alignment:.leading,spacing:6) {
            ScrollViewReader { proxy in
              ScrollView(.horizontal,showsIndicators:false) {
                HStack(spacing:8) {
                    chip(.all,"Tất cả (\(count))","square.grid.2x2")
                    chip(.pinned,"Được ghim (\(pinned))","pin")
                    chip(.date,"Theo ngày","calendar")
                }.padding(.vertical,2)
              }.onChange(of:filter) { selected in proxy.scrollTo(selected) }
            }
            if filter == .date, let date = day {
                Menu {
                    ForEach(days,id:\.self) { key in
                        Button { selectedDay = key } label: {
                            if key == date { Label(ProfileAlbum.label(key),systemImage:"checkmark") }
                            else { Text(ProfileAlbum.label(key)) }
                        }
                    }
                } label: {
                    HStack { Text(ProfileAlbum.label(date)); Image(systemName:"chevron.down") }.frame(minHeight:44)
                }.accessibilityLabel("Chọn ngày đăng").accessibilityValue(ProfileAlbum.label(date))
            }
        }.padding(.top,4)
    }
    private func chip(_ tab:AlbumFilter, _ title:String, _ icon:String) -> some View {
        let active = tab == filter
        return Button { filter = tab } label: {
            HStack(spacing:6) {
                Image(systemName:icon).font(.system(size:15,weight:.medium)).foregroundColor(.gold)
                Text(title).font(.subheadline.weight(.semibold)).foregroundColor(active ? .gold : .pageText)
            }.padding(.horizontal,13).padding(.vertical,6).frame(minHeight:46)
                .background(active ? Color.profileTint : .profileSurface,in:Capsule())
                .overlay(Capsule().strokeBorder(active ? Color.gold.opacity(0.35) : Color.edge,lineWidth:1))
        }.buttonStyle(.plain).accessibilityAddTraits(active ? .isSelected : []).id(tab)
    }
}

private struct AlbumTile:View {
    let moment:Moment
    let pinned:Bool
    let canPin:Bool
    @EnvironmentObject private var s:MobileStore
    var body:some View {
        ZStack(alignment:.topLeading) {
            Button { s.preview = moment } label: {
                Color.panel.aspectRatio(1,contentMode:.fit).overlay { Photo(moment:moment) }.clipShape(RoundedRectangle(cornerRadius:16,style:.continuous))
            }.buttonStyle(.plain)
            if canPin {
                Button {
                    guard let me = s.user else { return }
                    let next = ProfilePins.toggle(s.savedPins,owner:me.id,moment:moment)
                    if next == s.savedPins { s.notice("Bạn có thể ghim tối đa 4 ảnh. Hãy bỏ ghim một ảnh trước.") }
                    else { s.setPins(next,owner:me.id) }
                } label: {
                    Image(systemName:pinned ? "pin.fill":"pin").font(.system(size:15,weight:.semibold)).foregroundColor(pinned ? .onGold:.white)
                        .frame(width:30,height:30).background(pinned ? Color.sunFill : .black.opacity(0.68),in:Circle())
                        .frame(width:46,height:46).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel(pinned ? "Bỏ ghim ảnh" : "Ghim ảnh")
            }
        }
    }
}

private struct ProfileVisitors:View {
    @EnvironmentObject private var s:MobileStore
    @Environment(\.dismiss) private var dismiss
    var body:some View {
        NavigationView {
            ScrollView(showsIndicators:false) {
                LazyVStack(alignment:.leading,spacing:16) {
                    if s.isDemo { Text("Bản thử trên máy · Dữ liệu mẫu").font(.footnote).foregroundColor(.gold) }
                    if s.loading.contains("profile-views") { ProgressView().tint(.gold) }
                    if let error = s.errors["profile-views"] { Text(error).foregroundColor(.warningText) }
                    if let visits = s.profileVisits {
                        Text("\(visits.count) bạn trong 24 giờ qua").font(.headline)
                        if !s.isDemo { Text("Lượt xem trên LocketQMST được lưu tạm thời và có thể chưa đầy đủ.").foregroundColor(.muted).font(.subheadline) }
                        if s.isDemo || s.profileAccess.valid() {
                            ForEach(visits.people) { visit in
                                VStack(alignment:.leading,spacing:3) {
                                    NavigationFriend(person:s.person(visit.id))
                                    Text(visit.date.relative).font(.caption).foregroundColor(.muted).padding(.leading,60)
                                }
                            }
                        } else { Text("Danh sách người xem dành cho thành viên Gold.").foregroundColor(.muted) }
                    }
                }.padding(18).frame(maxWidth:600).frame(maxWidth:.infinity)
            }.background(Color.ink.ignoresSafeArea()).navigationTitle("Ai đã xem hồ sơ").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement:.cancellationAction) {
                        if !s.isDemo {
                            Button { Task { await s.loadProfileVisits(force:true) } } label: { Image(systemName:"arrow.clockwise") }
                                .accessibilityLabel("Tải lại lượt xem").disabled(s.loading.contains("profile-views"))
                        }
                    }
                    ToolbarItem(placement:.confirmationAction) { Button("Xong") { dismiss() } }
                }
        }.navigationViewStyle(.stack).tint(.gold).task { await s.loadProfileVisits() }
    }
}
