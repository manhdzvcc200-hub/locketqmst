import Foundation

@main struct AppUpdateTests {
    static func main() throws {
        let hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        func feed(_ version:String = "2.3.0", _ number:Int = 5, size:Int = 3, digest:String? = nil) throws -> Data {
            try JSONSerialization.data(withJSONObject:["version":version,"build":number,"ios":["bytes":size,"sha256":digest ?? hash] as [String:Any]] as [String:Any])
        }
        let data = try feed()
        let offer = try AppRelease.available(data,installed:4)!
        precondition(offer.filename == "LocketQMST-2.3.0-unsigned.ipa")
        precondition(offer.matches(Data("abc".utf8)))
        precondition(!offer.matches(Data("abd".utf8)))
        for build in [5,6] {
            let current = try AppRelease.available(data,installed:build)
            precondition(current == nil)
        }
        for invalid in try [feed("../3"),feed("2.3.0\n"),feed(size:0),feed(size:104857601),feed(digest:"bad"),feed("2.3.0",0)] {
            do { _ = try AppRelease.available(invalid,installed:1); fatalError("Invalid manifest accepted") }
            catch {}
        }
        if CommandLine.arguments.count == 3 {
            let feed = try Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1]))
            let ipa = try Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[2]))
            let current = try AppRelease.available(feed,installed:4)!
            precondition(current.matches(ipa))
            let installed = try AppRelease.available(feed,installed:current.build)
            precondition(installed == nil)
        }
        print("Update checks OK: newer, same, older, invalid metadata, file size and SHA-256")
    }
}
