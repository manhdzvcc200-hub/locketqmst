// Run from the repository root on a Mac with the Swift toolchain.
// swiftc native/ios/LocketQMST/MobileAPI.swift native/ios/Tests/TimelineTests.swift -o "$TMPDIR/qmst-timeline" && "$TMPDIR/qmst-timeline"
import Foundation

@main
struct TimelineTests {
    static func main() throws {
        let owner = "self"
        let mine = TimelineFilter.mine
        let latest = TimelineFilter.latest
        precondition(mine.rawValue == "history" && latest.rawValue == "feed")
        precondition(mine.query(owner:owner,cursor:nil) == ["limit":"30", "userId":owner])
        precondition(latest.query(owner:owner,cursor:nil) == ["limit":"18"])

        let rows: [Object] = [
            ["id":"friend-only", "userId":"friend"],
            ["id":"shared", "userId":"friend"],
            ["id":"shared", "userId":owner],
            ["id":"unknown"], ["id":"", "userId":owner],
        ]
        let first: Object = ["moments":rows, "cursor":"own-2", "hasMore":true]
        var history = PageData(), feed = PageData()
        try feed.apply(["moments":rows, "cursor":"feed-2", "hasMore":true])
        try history.apply(first,authorID:owner)
        precondition(feed.items.first?.id == "friend-only")
        precondition(history.loaded && history.items.map(\.id) == ["shared"])
        precondition(history.items.first?.userId == owner)
        precondition(mine.query(owner:owner,cursor:history.cursor) == ["limit":"30", "userId":owner, "cursor":"own-2"])
        precondition(latest.query(owner:owner,cursor:feed.cursor) == ["limit":"18", "cursor":"feed-2"])

        // A repeated cursor must stop paging, even if the server says hasMore.
        let next = rows + [["id":"older", "userId":owner]]
        try history.apply(["moments":next, "cursor":"own-2", "hasMore":true],more:true,authorID:owner)
        precondition(history.items.map(\.id) == ["shared","older"] && history.cursor == nil)
        do {
            try history.apply(["moments":"invalid"],authorID:owner)
            preconditionFailure("Invalid history was accepted")
        } catch is MobileFailure { }
        precondition(history.items.map(\.id) == ["shared","older"])
        try history.apply(["moments":[["id":"x", "userId":"friend"]]],authorID:owner)
        precondition(history.loaded && history.items.isEmpty && history.cursor == nil)
        precondition(feed.cursor == "feed-2")
        try bootstrapHistoryTests()
        try archiveTests()
        var parts = URLComponents(string:"https://example.invalid/api/history")!
        let marker = "a+b/==%2B &?#Ả"
        parts.setAPIQuery(FeedRequest(source:.archive,cursor:marker).query)
        precondition(parts.percentEncodedQuery?.contains("+") == false)
        precondition(parts.queryItems?.first { $0.name == "cursor" }?.value == marker)
        try videoTests()
        print("Timeline filters, owner bootstrap, archive, swipe boundaries and direct video request checks passed")
    }

    static func archiveTests() throws {
        let first: Object = ["id":"1","userId":"friend"]
        let second: Object = ["id":"2","userId":"other"]
        for token in ["sync", "", "  ", String(repeating:"a", count:4097)] {
            var stuck = PageData()
            try stuck.applyFeed(["moments":[first],"hasMore":true,"cursor":"sync"])
            try stuck.applyFeed(["moments":[first],"hasMore":true,"cursor":token],request:stuck.nextFeedPage!)
            precondition(stuck.nextFeedPage == FeedRequest(source:.archive))
            try stuck.applyFeed(["moments":[first,second],"hasMore":false],request:stuck.nextFeedPage!)
            precondition(stuck.nextFeedPage == nil && stuck.items.map(\.id) == ["1","2"])
        }
        var page = PageData()
        try page.applyFeed(["moments":[first],"hasMore":true,"cursor":"sync"])
        precondition(page.nextFeedPage == FeedRequest(source:.latest,cursor:"sync"))
        try page.applyFeed(["moments":[first],"hasMore":false,"cursor":"ignored"],request:page.nextFeedPage!)
        precondition(page.nextFeedPage?.source == .archive && page.nextFeedPage?.query == ["limit":"18"])
        try page.applyFeed(["moments":[first],"hasMore":true,"cursor":"old1"],request:page.nextFeedPage!)
        precondition(page.items.count == 1 && page.nextFeedPage?.query == ["limit":"18","cursor":"old1"])
        try page.applyFeed(["moments":[second,first],"hasMore":true,"cursor":"old2"],request:page.nextFeedPage!)
        precondition(page.neighbor(of:"1",step:1)?.id == "2" && page.neighbor(of:"2",step:-1)?.id == "1")
        precondition(page.neighbor(of:"1",step:-1) == nil && page.neighbor(of:"2",step:1) == nil)
        try page.applyFeed(["moments":[second],"hasMore":true,"cursor":"old1"],request:page.nextFeedPage!)
        precondition(page.nextFeedPage == nil && page.items.map(\.id) == ["1","2"])
        try page.applyFeed(["moments":[second],"hasMore":false])
        precondition(page.items.map(\.id) == ["2"] && page.nextFeedPage == FeedRequest(source:.archive))
        try page.applyFeed(["moments":[Object](),"hasMore":false],request:page.nextFeedPage!)
        precondition(page.nextFeedPage == nil)
    }

    static func videoTests() throws {
        let up = "https://storage.googleapis.com/upload/1"
        let cover = "https://firebasestorage.googleapis.com:443/upload/2"
        var start: Object = ["assetId":"0123456789abcdef1234","videoUploadUrl":up,"thumbnailUploadUrl":cover]
        let result = try VideoUpload.requests(start)
        for request in [result.movie,result.cover] {
            precondition(request.httpMethod == "POST" && !request.httpShouldHandleCookies)
            precondition(request.value(forHTTPHeaderField:"X-Goog-Upload-Command") == "upload, finalize")
            precondition(request.value(forHTTPHeaderField:"Cookie") == nil && request.value(forHTTPHeaderField:"X-CSRF-Token") == nil)
        }
        for url in ["http://storage.googleapis.com/u","https://storage.googleapis.com.evil.example/u","https://a@storage.googleapis.com/u",up+"#bad",up+"\\test",up+" ","https://storage.googleapis.com:444/u",cover] {
            start["videoUploadUrl"] = url
            precondition((try? VideoUpload.requests(start)) == nil)
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false)
        defer { try? FileManager.default.removeItem(at:folder) }
        let movieFile = folder.appendingPathComponent("test.mp4"), coverFile = folder.appendingPathComponent("test.jpg")
        try Data([1,2]).write(to:movieFile); try Data([3]).write(to:coverFile)
        let video = VideoUpload(movie:movieFile,cover:coverFile,duration:30)
        let data = try video.metadata(caption:"Hi",recipients:["f"])
        precondition(data.int("videoBytes") == 2 && data.int("thumbnailBytes") == 1 && data.int("duration") == 30)
        precondition((try? video.metadata(caption:"",recipients:[])) == nil)
        precondition((try? video.metadata(caption:String(repeating:"🧡",count:201),recipients:["f"])) == nil)
        precondition((try? VideoUpload(movie:movieFile,cover:coverFile,duration:30.1).metadata(caption:"",recipients:["f"])) == nil)
        try Data(repeating:3,count:300_001).write(to:coverFile)
        precondition((try? video.metadata(caption:"",recipients:["f"])) == nil)
    }

    static func bootstrapHistoryTests() throws {
        let owner = "self"
        let row: Object = ["id":"mine", "userId":owner]
        let first: Object = ["ownerId":owner, "moments":[row], "hasMore":true, "cursor":"own-2"]
        let empty: Object = ["ownerId":owner, "moments":[Object](), "hasMore":false, "cursor":NSNull()]
        let cold = PageData()
        guard var page = cold.bootstrapHistory(first,owner:owner,inFlight:false),
              let noPosts = cold.bootstrapHistory(empty,owner:owner,inFlight:false) else {
            preconditionFailure("Owner-scoped first pages should be reused")
        }
        precondition(noPosts.loaded && noPosts.items.isEmpty && noPosts.cursor == nil)
        precondition(page.loaded && page.items.map(\.id) == ["mine"])
        precondition(TimelineFilter.mine.query(owner:owner,cursor:page.cursor) == ["userId":owner,"limit":"30","cursor":"own-2"])
        precondition(cold.bootstrapHistory(first,owner:owner,inFlight:true) == nil)
        precondition(noPosts.bootstrapHistory(first,owner:owner,inFlight:false) == nil)
        precondition(page.bootstrapHistory(empty,owner:owner,inFlight:false) == nil)

        let second: Object = ["moments":[row,["id":"older","userId":owner]],"hasMore":true,"cursor":"own-3"]
        try page.apply(second,more:true,authorID:owner)
        precondition(page.items.map(\.id) == ["mine","older"] && page.cursor == "own-3")
        precondition(page.bootstrapHistory(first,owner:owner,inFlight:false) == nil)
        try page.apply(["moments":[["id":"latest","userId":owner]],"hasMore":false],authorID:owner)
        precondition(page.items.map(\.id) == ["latest"] && page.cursor == nil)

        // JSON numbers 0 and 1 can bridge to Swift Bool. Only actual JSON
        // booleans provide a reliable pagination signal.
        let malformed: [Object] = [
            [:], ["moments":[row],"hasMore":false], ["ownerId":"friend"],
            ["ownerId":owner,"moments":[row]], ["ownerId":owner,"moments":NSNull(),"hasMore":false],
            ["ownerId":"","moments":[Object](),"hasMore":false],
        ]
        let changes: [Object] = [
            ["ownerId":"friend"], ["warning":"partial"], ["error":"unavailable"],
            ["moments":[row,["id":"foreign","userId":"other"]]], ["moments":[["id":"no-author"]]],
            ["moments":[["id":" ","userId":owner]]], ["moments":[Object]()],
            ["moments":Array(repeating:row,count:31)], ["hasMore":1], ["hasMore":"true"], ["hasMore":false],
            ["cursor":""], ["cursor":42], ["cursor":NSNull()], ["cursor":"bad\nkey"],
            ["cursor":String(repeating:"a",count:4097)],
        ]
        for raw in malformed + changes.map({ first.merging($0) { _, value in value } }) {
            let fallback = cold.bootstrapHistory(raw,owner:owner,inFlight:false)
            precondition(fallback == nil && !cold.loaded && cold.cursor == nil)
        }
        precondition(cold.bootstrapHistory(empty,owner:"other",inFlight:false) == nil)
        precondition(cold.bootstrapHistory(["ownerId":"","moments":[Object](),"hasMore":false],owner:"",inFlight:false) == nil)
        var demand = cold
        try demand.apply(["moments":[row],"hasMore":false],authorID:owner)
        precondition(demand.loaded && demand.items.first?.id == "mine")
    }
}
