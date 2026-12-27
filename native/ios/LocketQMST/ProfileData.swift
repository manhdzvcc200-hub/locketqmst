import Foundation

extension Dictionary where Key == String, Value == Any {
    func countOrNil(_ key:String) -> Int? {
        guard let number = self[key] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              let value = self[key] as? Int, value >= 0 else { return nil }
        return value
    }
}

struct ProfileVisit: Identifiable {
    let id:String
    let date:String
}

struct MomentReport {
    struct Entry {
        let person: Person
        let date: String
        let emoji: String

        init(_ row: Object, reaction: Bool) {
            var identity = row
            // A reaction's id identifies the event, not its author.
            identity["id"] = row.text("userId").nonempty ?? row.text("uid").nonempty ?? (reaction ? "" : row.text("id"))
            identity["name"] = row.text("name").nonempty ?? row.text("full_name").nonempty ?? row.text("displayName")
            person = Person(identity)
            date = reaction ? row.text("createdAt") : row.text("viewedAt")
            emoji = reaction ? row.text("reaction") : ""
        }
    }
    let count: Int
    let viewers: [Entry]?
    let reactions: [Entry]
    let warning: String?

    init?(_ raw: Object, photo: Moment, owner: String, canReadViewers: Bool) {
        guard !owner.clean.isEmpty, photo.userId == owner, !photo.id.clean.isEmpty, raw.text("momentId") == photo.id,
              let total = raw.countOrNil("viewCount") ?? raw.countOrNil("count"),
              let events = raw["reactions"] as? [Object] else { return nil }
        count = total
        if canReadViewers, let lock = raw["viewersLocked"] as? NSNumber,
           CFGetTypeID(lock) == CFBooleanGetTypeID(), !lock.boolValue {
            var ids = Set<String>()
            let people = raw["viewers"] as? [Object] ?? raw.rows("views")
            viewers = people.compactMap { row -> Entry? in
                let entry = Entry(row,reaction:false)
                guard ids.count < total, !entry.person.id.clean.isEmpty, ids.insert(entry.person.id).inserted else { return nil }
                return entry
            }
        } else { viewers = nil }
        reactions = events.map { Entry($0,reaction:true) }
        warning = raw.rows("warnings").first?.text("message").clean.nonempty
    }
}
struct ProfileVisits {
    let count:Int
    var people:[ProfileVisit]
    let updatedAt:Date
    func fresh(now:Date = Date()) -> Bool { (0..<300).contains(now.timeIntervalSince(updatedAt)) }
    init?(_ raw:Object, canSeePeople:Bool, now:Date = Date()) {
        guard let count = raw.countOrNil("count") else { return nil }
        self.count = count; self.updatedAt = now
        var seen = Set<String>()
        people = []
        if canSeePeople {
            for row in raw.rows("viewers") where people.count < count {
                let id = row.text("id")
                if !id.clean.isEmpty && seen.insert(id).inserted { people.append(ProfileVisit(id:id,date:row.text("viewedAt"))) }
            }
        }
    }
}
struct ProfileAccess: Equatable {
    let gold:Bool
    let until:Date?
    init(_ raw:Object = [:]) {
        let tier = raw["verifiedMembershipTier"] == nil ? raw.text("membershipTier") : raw.text("verifiedMembershipTier")
        if let expiry = raw["verifiedTierExpiresAt"], !(expiry is NSNull) {
            let iso = ISO8601DateFormatter(); iso.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
            guard let value = expiry as? String, let parsed = iso.date(from:value) ?? ISO8601DateFormatter().date(from:value) else {
                gold = false; until = nil; return
            }
            until = parsed
        } else { until = nil }
        gold = ["gold","diamond"].contains(tier)
    }
    func valid(now:Date = Date()) -> Bool { gold && (until.map { $0 > now } ?? true) }
}

enum AlbumFilter: CaseIterable, Hashable { case all, pinned, date }
enum ProfilePins {
    static let limit = 4
    static func read(_ values:[String]) -> [String] {
        var seen = Set<String>()
        return Array(values.filter { !$0.clean.isEmpty && $0.utf16.count <= 256 && seen.insert($0).inserted }.prefix(limit))
    }
    static func toggle(_ pins:[String], owner:String, moment:Moment) -> [String] {
        let id = moment.id
        guard !owner.isEmpty, moment.userId == owner, !id.clean.isEmpty, id.utf16.count <= 256 else { return pins }
        if pins.contains(id) { return pins.filter { $0 != id } }
        return pins.count < limit ? [id] + pins : pins
    }
}

struct ProfileAlbum {
    private let own:[Moment]
    private var byDay:[String:[Moment]] = [:]
    let days:[String]
    init(_ items:[Moment], owner:String) {
        var seen = Set<String>()
        let moments = items.filter { !owner.isEmpty && $0.userId == owner && !$0.id.clean.isEmpty && seen.insert($0.id).inserted }
        own = moments
        let iso = ISO8601DateFormatter(), fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
        let format = DateFormatter(); format.locale = Locale(identifier:"en_US_POSIX")
        format.timeZone = TimeZone(identifier:"Asia/Ho_Chi_Minh"); format.dateFormat = "yyyy-MM-dd"
        for moment in moments {
            if let date = iso.date(from:moment.date) ?? fractional.date(from:moment.date) {
                byDay[format.string(from:date),default:[]].append(moment)
            }
        }
        days = byDay.keys.sorted(by:>)
    }
    static func label(_ day:String) -> String { day.split(separator:"-").reversed().joined(separator:"/") }
    func missing(_ pins:[String]) -> [String] { pins.filter { pin in !own.contains { $0.id == pin } } }
    func visible(_ filter:AlbumFilter, pins:[String], day:String?) -> [Moment] {
        if filter == .date { return day.flatMap { byDay[$0] } ?? [] }
        let pinned = pins.compactMap { id in own.first { $0.id == id } }
        return filter == .pinned ? pinned : pinned + own.filter { !pins.contains($0.id) }
    }
}

func pairedDays(_ moments:[Moment],owner:String,peer:String,now:Date = Date()) -> Int {
    guard !owner.isEmpty, !peer.isEmpty, peer != owner else { return 0 }
    let days = Set(ProfileAlbum(moments,owner:owner).days).intersection(ProfileAlbum(moments,owner:peer).days)
    var calendar = Calendar(identifier:.gregorian)
    calendar.timeZone = TimeZone(identifier:"Asia/Ho_Chi_Minh")!
    let format = DateFormatter()
    format.locale = Locale(identifier:"en_US_POSIX"); format.timeZone = calendar.timeZone; format.dateFormat = "yyyy-MM-dd"
    var day = calendar.startOfDay(for:now), count = 0
    if !days.contains(format.string(from:day)) { day = calendar.date(byAdding:.day,value:-1,to:day)! }
    while days.contains(format.string(from:day)) { count += 1; day = calendar.date(byAdding:.day,value:-1,to:day)! }
    return count
}
