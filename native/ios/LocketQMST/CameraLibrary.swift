import Foundation

enum CameraTool: String, Identifiable { case caption = "Caption", frame = "Khung ảnh", booth = "Khung PTB"; var id:String { rawValue } }
extension String {
    var cameraQuery:String { clean.folding(options:[.caseInsensitive,.diacriticInsensitive],locale:Locale(identifier:"vi_VN")).replacingOccurrences(of:"đ",with:"d") }
    var validInk:Bool { utf8.count == 7 && first == "#" && dropFirst().allSatisfy(\.isHexDigit) }
    var safeCaption:Bool { !clean.isEmpty && unicodeScalars.count <= 200 && !unicodeScalars.contains { scalar in
        scalar == "<" || scalar == ">" || (scalar.value < 32 && ![9,10,13].contains(scalar.value)) || scalar.value == 127
    } }
}
struct CaptionPreset: Identifiable, Equatable {
    let id:String, group:String, text:String, emoji:String, tool:String, basic:Bool
    var colors:[String], textColor:String
    init?(_ o:Object,community:Bool=false) {
        let sourceID = o.text("id").clean
        id = (community ? "community/":"") + sourceID
        group = community ? "Từ QMST":o.text("group")
        text = o.text("text").clean; emoji = o.text("emoji").clean; tool = community ? "":o.text("tool")
        basic = !community && o.flag("basic")
        colors = community ? [o.text("backgroundStart"),o.text("backgroundEnd")]:o["colors"] as? [String] ?? []
        textColor = o.text("textColor")
        guard !sourceID.isEmpty, sourceID.count <= 160, !group.isEmpty, text.safeCaption, emoji.utf16.count <= 12,
              (emoji.isEmpty || emoji.safeCaption), (2...5).contains(colors.count), colors.allSatisfy(\.validInk), textColor.validInk,
              !community || o.flag("enabled") else { return nil }
    }
    static let weather = ["☀️ Nắng","☁️ Nhiều mây","🌧️ Mưa","⛈️ Giông","❄️ Tuyết","🌫️ Sương mù"]
    static let signs = ["♑ Ma Kết","♒ Bảo Bình","♓ Song Ngư","♈ Bạch Dương","♉ Kim Ngưu","♊ Song Tử","♋ Cự Giải","♌ Sư Tử","♍ Xử Nữ","♎ Thiên Bình","♏ Bọ Cạp","♐ Nhân Mã"]
    var choices:[String] {
        switch tool { case "weather": return Self.weather; case "zodiac": return Self.signs; case "review":return (1...5).map { "\($0)/5" }; default:return [] }
    }
    var prompt:String? {
        ["text":"Nội dung","color":"Nội dung","location":"Địa điểm","review":"Bạn đang đánh giá gì?","music":"Tên bài hát","weather":"Nhiệt độ (°C)","quote":"Trích dẫn","news":"Tiêu đề","poll":"Câu hỏi để bạn bè trả lời"][tool]
    }
    var label:String {
        switch tool { case "time":return "🕒 Giờ hiện tại"; case "streak":return "🔥 Chuỗi QMST"; case "zodiac":return "♐ Cung hoàng đạo"; default: return [emoji,text].filter { !$0.isEmpty }.joined(separator:" ") }
    }
    func style(_ caption:String) -> Object? {
        let full = caption.clean
        guard full.safeCaption else { return nil }
        let icon = !emoji.isEmpty && full.hasPrefix(emoji+" ") ? emoji : ""
        let body = icon.isEmpty ? full : String(full.dropFirst(icon.count+1)).clean
        guard !body.isEmpty, icon.isEmpty || icon + " " + body == full else { return nil }
        return ["text":body,"emoji":icon,"colors":colors,"textColor":textColor]
    }
    func compose(_ first:String="", other:String="", choice:Int=0, streak:Int, partial:Bool=false, now:Date=Date()) -> String? {
        let value = first.clean, extra = other.clean.isEmpty ? "" : " — " + other.clean
        if prompt != nil && value.isEmpty { return nil }
        let result:String
        switch tool {
        case "":result = label
        case "text","color":result = value
        case "poll":result = "👍 "+value
        case "review":guard (0...4).contains(choice) else { return nil };result = "⭐ \(value) · \(choice+1)/5"
        case "music":result = "🎵 "+value+extra
        case "quote":result = "❝ "+value+extra
        case "news":result = "Tin nóng · "+value
        case "location":result = "📍 "+value
        case "weather":
            guard let number = Double(value.replacingOccurrences(of:",",with:".")), (-100...70).contains(number), Self.weather.indices.contains(choice) else {return nil}
            let c = Self.weather[choice].split(separator:" ",maxSplits:1)
            let degrees = floor(number * 10 + 0.5) / 10
            let temp = degrees.rounded() == degrees ? String(Int(degrees)) : String(degrees)
            result = "\(c[0]) \(temp)°C · \(c[1])"
        case "time":
            let format = DateFormatter();format.locale = Locale(identifier:"vi_VN");format.dateFormat = "h:mm a";format.amSymbol = "SA";format.pmSymbol = "CH"
            result = "🕒 "+format.string(from:now)
        case "streak":result = "🔥 \(streak) ngày chuỗi QMST" + (partial ? " · lịch sử đã tải":"")
        case "zodiac":guard Self.signs.indices.contains(choice) else {return nil};result = Self.signs[choice].split(separator:" ",maxSplits:1).joined(separator:" Mùa ")
        default:return nil
        }
        return result.safeCaption && (tool.isEmpty || result.utf16.count <= 140) ? result:nil
    }
}
struct CommunityFrame {
    let background:String, border:String, textColor:String, label:String, decoration:String
    init?(_ row:Object) {
        background = row.text("background"); border = row.text("border"); textColor = row.text("textColor")
        label = row.text("label").clean; decoration = row.text("decoration").nonempty ?? "none"
        guard row.flag("enabled"), ["grid","strip"].contains(row.text("layout")),
              row.text("id").range(of:"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$",options:.regularExpression) != nil,
              row.text("name").safeCaption, row.text("name").utf16.count <= 80,
              background.validInk, border.validInk, textColor.validInk,
              label.isEmpty || (label.safeCaption && label.utf16.count <= 80),
              ["none","sparkle","hearts","daisy","checker","film"].contains(decoration) else { return nil }
    }
}
struct CameraFrame: Identifiable {
    private(set) var community:CommunityFrame?
    init?(community row:Object) {
        guard let design = CommunityFrame(row) else { return nil }
        community = design; id = "community/" + row.text("id"); name = row.text("name").clean
        slots = []; image = ""; thumb = ""; category = "Từ QMST"; localArt = ""
    }
    let id:String, name:String, image:String, thumb:String, slots:[CGRect], category:String, localArt:String
    var booth:Bool { !slots.isEmpty }
    var cacheID:String {
        if let design = community {
            return [id,design.background,design.border,design.textColor,design.decoration,design.label].joined(separator:"/")
        }
        return (booth ? "booth/":"frame/") + id + "/" + image
    }
    static func allowed(_ path:String,booth:Bool) -> Bool {
        let root = booth ? "/api/photobooth-library/image/":"/assets/"
        let prefix = booth ? "(?:booth-|vote-)":"(?:regular-|qmst-|vote-)"
        let pattern = "^"+root+"(?:thumbnails|optimized)/"+prefix+"[a-zA-Z0-9_-]{1,174}[.](?:webp|png|jpe?g)$"
        return path.utf8.count < 260 && path.range(of:pattern,options:[.regularExpression,.caseInsensitive]) == (path.startIndex..<path.endIndex)
    }
    init?(_ o:Object,booth:Bool,local:Bool=false) {
        id=o.text("id");name=o.text("name").clean;image=o.text("imageUrl");thumb=o.text("thumbnailUrl")
        category=local ? "QMST":String(o.text("category").prefix(80));localArt=local ? o.text("art"):""
        guard !id.clean.isEmpty,id.utf16.count<=160,!name.isEmpty,name.utf16.count<=260,
              (local ? !localArt.isEmpty : Self.allowed(image,booth:booth) && Self.allowed(thumb,booth:booth)) else {return nil}
        let cells = o.rows("windows")
        guard booth ? (2...8).contains(cells.count):cells.isEmpty else {return nil}
        var boxes = [CGRect]()
        for cell in cells {
            func number(_ key:String) -> Double? {
                guard let value = cell[key] as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID() else {return nil}
                return value.doubleValue
            }
            guard let x=number("x"),let y=number("y"),let w=number("width"),let h=number("height"),x>=0,y>=0,w>0,h>0,x+w<=1.001,y+h<=1.001 else {return nil}
            boxes.append(CGRect(x:x,y:y,width:w,height:h))
        }
        slots=boxes
    }
}
// Persist IDs, not artwork or cache keys. Admin edits can change either
// without changing a frame's identity. Only the current catalog is shown.
enum FrameFavorites {
    static func key(userID:String?,demo:Bool,booth:Bool) -> String? {
        guard let id=userID,!id.clean.isEmpty else {return nil}
        let owner=demo ? "demo":"user/"+id
        return "qmst.camera.favorites/"+(booth ? "booth/":"frame/")+owner
    }
    static func load(_ key:String,defaults:UserDefaults = .standard) -> Set<String> {
        Set(defaults.stringArray(forKey:key) ?? [])
    }
    static func toggle(_ frame:CameraFrame,key:String,defaults:UserDefaults = .standard) -> Set<String> {
        let ids=load(key,defaults:defaults).symmetricDifference([frame.id])
        defaults.set(ids.sorted(),forKey:key)
        return ids
    }
    static func inCatalog(_ frames:[CameraFrame],ids:Set<String>) -> [CameraFrame] {
        frames.filter {ids.contains($0.id)}
    }
}
enum CameraAssets {
    static func load(_ file:String) -> [Object] {
        guard let url=Bundle.main.url(forResource:file,withExtension:"json"),let data=try? Data(contentsOf:url) else {return []}
        return (try? JSONSerialization.jsonObject(with:data) as? [Object]) ?? []
    }
    static let captions:[CaptionPreset] = load("captions").compactMap { CaptionPreset($0) }
    static let frames:[CameraFrame] = load("frames").compactMap { CameraFrame($0,booth:!$0.rows("windows").isEmpty,local:true) }
}
