import SwiftUI

struct CameraOption: View {
    let title:String, symbol:String
    var active:Bool = false
    var action:() -> Void
    var body:some View {
        Button(action:action) {
            HStack(spacing:6) {
                Image(systemName:symbol).foregroundColor(.gold)
                Text(title).foregroundColor(active ? .gold:.pageText).fixedSize(horizontal:false,vertical:true)
            }.font(.subheadline.bold()).multilineTextAlignment(.center).padding(.horizontal,5).padding(.vertical,6)
                .frame(maxWidth:.infinity,minHeight:46)
                .background(active ? Color.profileTint:.profileControl,in:RoundedRectangle(cornerRadius:16))
                .overlay(RoundedRectangle(cornerRadius:16).stroke(active ? Color.gold.opacity(0.34):Color.edge))
        }.buttonStyle(.plain)
    }
}
struct CaptionChip:View {
    let item:CaptionPreset
    let title:String
    var body:some View {
        let colors=item.colors.map {Color(uiColor:.cameraInk($0))}
        Text(title).font(.subheadline.bold()).multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.7)
            .foregroundColor(Color(uiColor:.cameraInk(item.textColor))).padding(.horizontal,14).padding(.vertical,9)
            .background(LinearGradient(colors:colors,startPoint:.top,endPoint:.bottom),in:RoundedRectangle(cornerRadius:22))
    }
}
private struct LibraryChoices:View {
    let choices:[String], active:String
    let select:(String)->Void
    var body:some View {
        ScrollView(.horizontal,showsIndicators:false) {
            HStack(spacing:8) {
                ForEach(choices,id:\.self) { title in
                    let picked=active==title
                    Button {select(title)} label:{
                        Text(title).font(.subheadline.bold()).foregroundColor(picked ? .onGold:.pageText)
                            .padding(.horizontal,15).padding(.vertical,10).background(picked ? Color.sunFill:.profileControl,in:Capsule())
                            .frame(minHeight:44)
                    }.accessibilityAddTraits(picked ? .isSelected:[])
                }
            }
        }
    }
}
private struct CaptionTool:View {
    @EnvironmentObject var s:MobileStore
    let item:CaptionPreset
    let back:()->Void
    let apply:(CaptionPreset,String)->Void
    @State private var first=""
    @State private var other=""
    @State private var choice=0
    @State private var bg=Color.black
    @State private var fg=Color.white
    private func hex(_ color:Color)->String {
        var red:CGFloat=0, green:CGFloat=0, blue:CGFloat=0, alpha:CGFloat=0
        UIColor(color).getRed(&red,green:&green,blue:&blue,alpha:&alpha)
        func byte(_ value:CGFloat) -> Int { max(0,min(255,Int((value*255).rounded()))) }
        return String(format:"#%02X%02X%02X",byte(red),byte(green),byte(blue))
    }
    private var design:CaptionPreset {
        var result=item
        if item.tool=="color" {result.colors=[hex(bg),hex(bg)];result.textColor=hex(fg)}
        return result
    }
    private var label:String? { item.compose(first,other:other,choice:choice,streak:s.streak,partial:s.partialStreak) }
    var body:some View {
        ScrollView(showsIndicators:false) {
            VStack(alignment:.leading,spacing:15) {
                Button("‹   Tất cả caption",action:back).frame(minHeight:44)
                Text(item.label).font(.headline)
                if let prompt=item.prompt {TextField(prompt,text:$first).fieldSkin()}
                if item.tool=="music" || item.tool=="quote" {TextField(item.tool=="music" ? "Nghệ sĩ (tùy chọn)":"Tác giả (tùy chọn)",text:$other).fieldSkin()}
                if !item.choices.isEmpty {
                    LibraryChoices(choices:item.choices,active:item.choices[choice]) {value in choice=item.choices.firstIndex(of:value) ?? 0}
                }
                if item.tool=="color" {
                    ColorPicker("Màu nền",selection:$bg,supportsOpacity:false)
                    ColorPicker("Màu chữ",selection:$fg,supportsOpacity:false)
                }
                if item.tool=="music" {Text("Chỉ hiển thị tên bài hát và nghệ sĩ.").font(.footnote).foregroundColor(.muted)}
                if item.tool=="poll" {Text("Bạn bè có thể trả lời bằng tin nhắn.").font(.footnote).foregroundColor(.muted)}
                if item.tool=="weather" {Text("Nhập nhiệt độ từ −100 đến 70°C rồi chọn thời tiết.").font(.footnote).foregroundColor(.muted)}
                if let result=label {CaptionChip(item:design,title:result).frame(maxWidth:.infinity)}
                else if !first.isEmpty {Text("Kiểm tra nội dung và giới hạn 140 ký tự.").foregroundColor(.warningText).font(.footnote)}
                Button("Thêm vào ảnh") { if let result=label { apply(design,result) } }.buttonStyle(Press(primary:true)).disabled(label==nil).opacity(label==nil ? 0.5:1)
            }.padding(.vertical)
        }.onAppear {
            if item.tool=="text" || item.tool=="color" {first=s.draftCaption}
            if item.tool=="review" {choice=4}
            bg=Color(uiColor:.cameraInk(item.colors[0]));fg=Color(uiColor:.cameraInk(item.textColor))
        }
    }
}
private struct CameraFrameTile:View {
    @EnvironmentObject var s:MobileStore
    let item:CameraFrame, selected:Bool, busy:Bool
    let retry:Int
    @State private var image:UIImage?
    var body:some View {
        VStack(alignment:.leading,spacing:8) {
            Color(uiColor:.cameraInk(item.booth ? "#3C3A47":"#898696")).aspectRatio(1,contentMode:.fit).overlay {
                if let image=image { Image(uiImage:image).resizable().scaledToFit() }
                else { Image(systemName:"photo").foregroundColor(.white) }
            }.overlay(alignment:.topLeading) {
                if item.booth { Text("\(item.slots.count) ô").font(.caption.bold()).foregroundColor(.white).padding(.horizontal,8).padding(.vertical,3).background(.black.opacity(0.78),in:Capsule()).padding(5) }
            }.overlay {if busy { ProgressView().tint(.gold) }}.clipShape(RoundedRectangle(cornerRadius:12))
            Text(item.name).font(.subheadline.weight(.semibold)).lineLimit(2).foregroundColor(.pageText).multilineTextAlignment(.leading)
        }.padding(8).background(Color.profileControl,in:RoundedRectangle(cornerRadius:18))
            .overlay(RoundedRectangle(cornerRadius:18).stroke(selected ? Color.gold:.edge))
            .task(id:retry) {image=try? await s.frameImage(item,small:true)}
    }
}
struct CameraLibrarySheet:View {
    @EnvironmentObject var s:MobileStore
    @Environment(\.dismiss) private var dismiss
    let tool:CameraTool
    @ObservedObject var editor:PhotoEditor
    let chooseBooth:(LoadedFrame)->Void
    @State private var favorites=Set<String>()
    @State private var loadedKey:String?
    @State private var frames=[CameraFrame]()
    @State private var captions=[CaptionPreset]()
    @State private var group="Tất cả"
    @State private var query=""
    @State private var edit:CaptionPreset?
    @State private var retry=0
    @State private var issue=""
    @State private var busyID=""
    @State private var loading=true
    @State private var operation:Task<Void,Never>?
    private var booth:Bool {tool == .booth}
    private var caption:Bool {tool == .caption}
    private var favoriteKey:String? {
        guard !caption, s.isDemo || s.mayFrame else { return nil }
        return FrameFavorites.key(userID:s.user?.id,demo:s.isDemo,booth:booth)
    }
    private var saved:Set<String> { loadedKey != nil && loadedKey == favoriteKey ? favorites:[] }
    private var likedFrames:[CameraFrame] { FrameFavorites.inCatalog(frames,ids:saved) }
    private func toggleFavorite(_ frame:CameraFrame) {
        guard let key=favoriteKey, key==loadedKey, !s.signingOut, busyID.isEmpty else { return }
        favorites=FrameFavorites.toggle(frame,key:key)
    }
    private var groups:[String] {
        if caption {var seen=Set<String>();return captions.map(\.group).filter {seen.insert($0).inserted}}
        if booth {return Set(frames.map { $0.slots.count }).sorted().map {"\($0) ô"}}
        return []
    }
    private var visibleCaptions:[CaptionPreset] {
        let search=query.cameraQuery
        return captions.filter { (group=="Tất cả" || $0.group==group) && (search.isEmpty || ($0.label+" "+$0.group).cameraQuery.contains(search)) }
    }
    private var visibleFrames:[CameraFrame] {
        guard favoriteKey != nil else { return [] }
        let search=query.cameraQuery
        let source:[CameraFrame]
        switch group {
        case "Tất cả": source=frames
        case "Yêu thích": source=likedFrames
        default: source=frames.filter { "\($0.slots.count) ô"==group }
        }
        return search.isEmpty ? source:source.filter { ($0.name+" "+$0.category).cameraQuery.contains(search) }
    }
    private var activeID:String? { (booth ? editor.boothFrame:editor.selectedFrame)?.item.id }
    var body:some View {
        VStack(spacing:10) {
            HStack {
                Text(tool.rawValue).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                Spacer()
                if edit==nil && (caption || favoriteKey != nil) {Text(String(caption ? captions.count:frames.count)).font(.headline).foregroundColor(.gold)}
                RoundAction(symbol:"xmark",label:"Đóng thư viện") { dismiss() }
            }.padding(.top,10)
            if let current=edit { CaptionTool(item:current,back:{edit=nil},apply:use) }
            else if !caption && !s.isDemo && !s.mayFrame { locked }
            else { library }
        }.padding(.horizontal,16).frame(maxWidth:600).frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.top)
            .foregroundColor(.pageText).background(Color.ink.ignoresSafeArea()).tint(.gold)
            .task(id:favoriteKey) {
                loadedKey=favoriteKey
                favorites=loadedKey.map {FrameFavorites.load($0)} ?? []
            }
            .task(id:retry) {await load()}.onDisappear {operation?.cancel()}
    }
    private var locked:some View {
        ScrollView(showsIndicators:false) {
            VStack(spacing:18) {
                Image(systemName:"lock").font(.largeTitle).foregroundColor(.gold)
                Text("Khung dành cho Gold").font(.headline)
                Text("Bạn vẫn có thể chụp ảnh đơn hoặc ghép 4 ảnh ngay trên máy.").multilineTextAlignment(.center).foregroundColor(.muted)
                Button("Trở về camera") { dismiss() }.buttonStyle(Press(primary:true))
                if !booth && editor.selectedFrame != nil { Button("Gỡ khung") {editor.selectedFrame=nil;dismiss()} }
            }.padding(.vertical,25)
        }
    }
    private var library:some View {
        VStack(spacing:10) {
            TextField(caption ? "Tìm caption, cảm xúc…":"Tìm tên khung…",text:$query).fieldSkin()
            if !caption {
                let title="Yêu thích (\(likedFrames.count))"
                LibraryChoices(choices:["Tất cả",title]+groups,active:group=="Yêu thích" ? title:group) {
                    group=$0==title ? "Yêu thích":$0
                }
            } else if !groups.isEmpty { LibraryChoices(choices:["Tất cả"]+groups,active:group) {group=$0} }
            if !issue.isEmpty {HStack { Text(issue).foregroundColor(.warningText).font(.footnote);Spacer();Button("Thử lại"){retry+=1} }}
            if loading || !busyID.isEmpty { ProgressView().tint(.gold) }
            ScrollView(showsIndicators:false) {
                VStack(alignment:.leading,spacing:12) {
                    if s.isDemo && !caption {
                        Text(booth ? "Khung mẫu · Chọn một khung rồi chụp từng ô. Đăng nhập Gold để mở kho PTB.":"Khung mẫu · Đăng nhập Gold để mở kho khung ảnh.").font(.footnote).foregroundColor(.muted)
                    }
                    if caption && s.draftPreset != nil { Button("Dùng chữ thường, giữ nội dung") {s.draftPreset=nil;dismiss()}.frame(minHeight:44).foregroundColor(.gold) }
                    if tool == .frame && editor.selectedFrame != nil { Button("Gỡ khung") {editor.selectedFrame=nil;dismiss()}.frame(minHeight:44).foregroundColor(.gold) }
                    if !loading && issue.isEmpty && visibleCaptions.isEmpty && visibleFrames.isEmpty {
                        Text(!caption && group=="Yêu thích" && likedFrames.isEmpty
                            ? "Chạm vào tim trên khung để lưu vào mục Yêu thích.":"Không tìm thấy mẫu phù hợp.").foregroundColor(.muted)
                    }
                    if caption { captionList } else { frameGrid }
                }.padding(.bottom,25)
            }.id(group+"/"+query)
        }
    }
    private var captionList:some View {
        LazyVStack(spacing:10) {
            ForEach(visibleCaptions) { item in
                Button {
                    if let label=item.compose(streak:s.streak,partial:s.partialStreak),item.tool != "zodiac" {use(item,label)} else {edit=item}
                } label:{
                    HStack {
                        CaptionChip(item:item,title:item.label)
                        Spacer(minLength:5)
                        Image(systemName:item.id==s.draftPreset?.id ? "checkmark.circle.fill":(item.tool.isEmpty ? "plus":"chevron.right")).foregroundColor(.muted)
                    }.padding(10).background(Color.profileSurface,in:RoundedRectangle(cornerRadius:18))
                }.buttonStyle(.plain)
            }
        }
    }
    private var frameGrid:some View {
        LazyVGrid(columns:[GridItem(.flexible()),GridItem(.flexible())],alignment:.center,spacing:12) {
            ForEach(visibleFrames) {frame in
                ZStack(alignment:.topTrailing) {
                    Button {pick(frame)} label: {
                        CameraFrameTile(item:frame,selected:activeID==frame.id,busy:busyID==frame.id,retry:retry)
                    }
                    favoriteButton(frame).padding(8)
                }.buttonStyle(.plain).disabled(!busyID.isEmpty)
            }
        }
    }
    private func favoriteButton(_ frame:CameraFrame) -> some View {
        let liked=saved.contains(frame.id)
        return Button { toggleFavorite(frame) } label: {
            Image(systemName:liked ? "heart.fill":"heart").font(.system(size:17,weight:.semibold))
                .foregroundColor(liked ? .berry:.pageText).frame(width:32,height:32)
                .background(Color.ink.opacity(0.94),in:Circle()).frame(width:44,height:44).contentShape(Rectangle())
        }.accessibilityLabel(Text((liked ? "Bỏ yêu thích ":"Yêu thích ")+frame.name))
            .accessibilityAddTraits(liked ? .isSelected:[])
    }
    private func use(_ item:CaptionPreset,_ label:String) {
        guard item.basic || s.mayStyle else {edit=nil;issue="Chọn lại caption phù hợp với tài khoản.";return}
        s.draftPreset=item;s.draftCaption=label;dismiss()
    }
    private func pick(_ frame:CameraFrame) {
        guard busyID.isEmpty, s.isDemo || s.mayFrame else {return}
        let owner=s.sessionNumber;busyID=frame.id;issue=""
        operation=Task { @MainActor in
            defer {busyID=""}
            do {
                let image=try await s.frameImage(frame,small:false)
                try Task.checkCancellation()
                guard owner==s.sessionNumber, s.isDemo || s.mayFrame else {return}
                let picked=LoadedFrame(item:frame,image:image)
                if booth {chooseBooth(picked)} else {editor.selectedFrame=picked}
                dismiss()
            } catch is CancellationError {return}
            catch {issue="Chưa tải được khung này. Chạm lại để thử."}
        }
    }
    @MainActor private func load() async {
        loading=true;issue="";defer{loading=false}
        do {
            if caption {
                captions=CameraAssets.captions.filter { $0.basic || s.mayStyle }
                if s.mayStyle {
                    let result=try await s.library("creative-content")
                    var seen=Set<String>()
                    let extra=result.rows("captions").prefix(100).compactMap {CaptionPreset($0,community:true)}.filter {seen.insert($0.id).inserted}
                    captions=extra+captions
                }
            } else if s.isDemo {frames=CameraAssets.frames.filter {$0.booth==booth}}
            else if s.mayFrame {
                let result=try await s.library(booth ? "photobooth-library":"frame-library")
                var seen=Set<String>()
                frames=result.rows("frames").prefix(1000).compactMap { CameraFrame($0,booth:booth) }.filter {seen.insert($0.id).inserted}
                if !booth {
                    do {
                        let creative = try await s.library("creative-content")
                        let extra = creative.rows("frames").prefix(100).compactMap { CameraFrame(community:$0) }
                        frames = extra.filter { seen.insert($0.id).inserted } + frames
                    } catch {
                        if error is CancellationError || (error as? MobileFailure)?.expired == true { throw error }
                        issue = "Chưa tải được khung mới từ quản trị viên."
                    }
                }
                if frames.isEmpty && issue.isEmpty {issue="Chưa có khung để hiển thị."}
            }
        } catch is CancellationError {return}
        catch {
            if (error as? MobileFailure)?.expired==true { s.handle(error);return }
            issue=caption && !captions.isEmpty ? "Chưa tải được mẫu mới từ quản trị viên.":"Chưa tải được thư viện. Kiểm tra kết nối rồi thử lại."
        }
    }
}
