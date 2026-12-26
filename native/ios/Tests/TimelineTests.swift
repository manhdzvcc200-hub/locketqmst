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
        print("Timeline filters, owner pagination, refresh and malformed response passed")
    }
}
