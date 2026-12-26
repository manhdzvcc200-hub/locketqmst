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
        print("Timeline filters, owner bootstrap, safe fallback, pagination and refresh passed")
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
