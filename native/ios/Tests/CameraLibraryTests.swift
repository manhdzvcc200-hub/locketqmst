import Foundation

@main struct CameraLibraryTests {
    static func main() throws {
        let root = URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
        func rows(_ file:String) throws -> [Object] {
            let data = try Data(contentsOf:root.appendingPathComponent(file+".json"))
            return try JSONSerialization.jsonObject(with:data) as! [Object]
        }
        let catalog = try rows("captions")
        let presets = catalog.compactMap { CaptionPreset($0) }
        precondition(Set(presets.map(\.id)).count == 401 && presets.count == catalog.count)
        precondition(presets.filter(\.basic).count == 128 && presets.filter { !$0.tool.isEmpty }.count == 12)
        precondition("Đời thường".cameraQuery == "doi thuong")
        for item in presets {
            let style = item.style(item.label)!
            precondition([style.text("emoji"),style.text("text")].filter { !$0.isEmpty }.joined(separator:" ") == item.label)
        }
        func caption(_ tool:String,_ text:String = "",_ choice:Int = 0) -> String? {
            presets.first { $0.tool == tool }?.compose(text,choice:choice,streak:7)
        }
        precondition(caption("weather","27,5") == "☀️ 27.5°C · Nắng" && caption("weather","120") == nil)
        precondition(caption("review","Bánh",4) == "⭐ Bánh · 5/5" && caption("zodiac","",2) == "♓ Mùa Song Ngư")
        precondition(caption("streak") == "🔥 7 ngày chuỗi QMST" && caption("location","  ") == nil)
        precondition(caption("music","<b>") == nil && presets[0].style(String(repeating:"a",count:201)) == nil)
        var extra = catalog[0]
        extra["backgroundStart"] = "#123456"; extra["backgroundEnd"] = "#ABCDEF"
        precondition(CaptionPreset(extra,community:true) == nil)
        extra["enabled"] = true
        precondition(CaptionPreset(extra,community:true)?.basic == false)
        var custom:Object = ["id":"spring","enabled":true,"layout":"grid","name":"Xuân","label":"Hẹn nhau",
                             "background":"#FFFF00","textColor":"#000000","border":"#ABCDEF","decoration":"hearts"]
        let design = CameraFrame(community:custom)!
        precondition(!design.booth && design.community?.label == "Hẹn nhau" && design.image.isEmpty)
        custom["decoration"] = "other"
        precondition(CameraFrame(community:custom) == nil)
        custom["decoration"] = "film"; custom["enabled"] = false
        precondition(CameraFrame(community:custom) == nil)
        let raw = try rows("frames")
        let frames = raw.compactMap { CameraFrame($0,booth:!$0.rows("windows").isEmpty,local:true) }
        precondition(frames.filter(\.booth).map { $0.slots.count }.sorted() == [2,3,4,5,6])
        precondition(frames.filter { !$0.booth }.count == 3 && frames.allSatisfy { Data(base64Encoded:$0.localArt) != nil })
        precondition(CameraFrame.allowed("/assets/optimized/qmst-ice.webp",booth:false))
        precondition(CameraFrame.allowed("/api/photobooth-library/image/optimized/vote-1234.webp",booth:true))
        precondition(!CameraFrame.allowed("/assets/optimized/booth-a.png",booth:true))
        var bad = raw.first { !$0.rows("windows").isEmpty }!
        bad["windows"] = Array(repeating:["x":0.9,"y":0,"width":0.3,"height":1],count:2)
        precondition(CameraFrame(bad,booth:true,local:true) == nil)
        checkFavorites(design,custom,frames)
        print("401 captions, 128 basic presets, tools, scoped frame favorites, community visibility and 2–6 cell PTB layouts passed.")
    }
    static func checkFavorites(_ design:CameraFrame,_ custom:Object,_ frames:[CameraFrame]) {
        let suite="qmst.tests.favorites."+UUID().uuidString
        let defaults=UserDefaults(suiteName:suite)!
        defer {defaults.removePersistentDomain(forName:suite)}
        precondition(FrameFavorites.key(userID:nil,demo:false,booth:false)==nil)
        precondition(FrameFavorites.key(userID:" ",demo:true,booth:false)==nil)
        let user=FrameFavorites.key(userID:"me",demo:false,booth:false)!
        let other=FrameFavorites.key(userID:"other",demo:false,booth:false)!
        let booth=FrameFavorites.key(userID:"me",demo:false,booth:true)!
        let demo=FrameFavorites.key(userID:"me",demo:true,booth:false)!
        let sample=frames.first(where:{$0.booth})!
        precondition(FrameFavorites.toggle(design,key:user,defaults:defaults)==[design.id])
        precondition(FrameFavorites.toggle(sample,key:booth,defaults:defaults)==[sample.id])
        for key in [other,demo] {precondition(FrameFavorites.load(key,defaults:defaults).isEmpty)}
        let saved=FrameFavorites.load(user,defaults:defaults)
        precondition(saved==[design.id] && FrameFavorites.inCatalog(frames,ids:saved).isEmpty)
        var edited=custom
        edited["name"]="Tết";edited["enabled"]=true
        let renamed=CameraFrame(community:edited)!
        precondition(FrameFavorites.inCatalog(frames+[renamed],ids:saved).map(\.name)==["Tết"])
        precondition(FrameFavorites.toggle(renamed,key:user,defaults:defaults).isEmpty)
        precondition(FrameFavorites.load(user,defaults:defaults).isEmpty)
        precondition(FrameFavorites.load(booth,defaults:defaults)==[sample.id])
    }
}
