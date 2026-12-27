import Foundation

@main
struct TemporaryMediaTests {
    static func main() throws {
        let fm = FileManager.default, now = Date()
        let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        try fm.createDirectory(at:root,withIntermediateDirectories:false)
        defer { try? fm.removeItem(at:root) }
        func old(_ file:URL) throws { try fm.setAttributes([.modificationDate:now.addingTimeInterval(-90_000)],ofItemAtPath:file.path) }
        func sample(_ name:String, stale:Bool = true) throws -> URL {
            let file = root.appendingPathComponent(name)
            try Data([1]).write(to:file)
            if stale { try old(file) }
            return file
        }
        func directory(_ child:String, fresh:Bool = false) throws -> URL {
            let folder = root.appendingPathComponent(TemporaryMedia.videoPrefix + UUID().uuidString)
            try fm.createDirectory(at:folder,withIntermediateDirectories:false)
            let path = folder.appendingPathComponent(child)
            try Data([2]).write(to:path)
            if !fresh { try old(path) }
            try old(folder)
            return folder
        }
        func recap() -> String { "QMST-Recap-" + UUID().uuidString + ".mp4" }
        let stale = try [sample(recap()),directory("source.mov"),directory("video.mp4"),directory("cover.jpg")]
        let keep = try [sample(recap(),stale:false),sample("family.mp4"),sample("QMST-Recap-my-photo.mp4"),
                        directory("personal.mov"),directory("video.mp4",fresh:true),sample(UUID().uuidString)]
        let alias = root.appendingPathComponent(recap())
        try fm.createSymbolicLink(at:alias,withDestinationURL:keep[1])
        for _ in 0..<2 { TemporaryMedia.prune(in:root,now:now) }
        precondition(stale.allSatisfy { !fm.fileExists(atPath:$0.path) })
        precondition((keep+[alias]).allSatisfy { fm.fileExists(atPath:$0.path) })
        print("iOS cache checks passed, 4 expired items removed and 7 protected items preserved")
    }
}
