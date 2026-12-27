import Foundation

@main struct ProfileTests {
    static func main() {
        let now = Date(timeIntervalSince1970:1_700_000_000)
        let raw:Object = ["count":3,"viewers":[["id":"an"],["id":"an"],["id":""],["id":"minh"]]]
        let visible = ProfileVisits(raw,canSeePeople:true,now:now)!
        precondition(visible.count == 3 && visible.people.map(\.id) == ["an","minh"])
        precondition(ProfileVisits(raw,canSeePeople:false)?.people.isEmpty == true)
        precondition(visible.fresh(now:now.addingTimeInterval(299)))
        precondition(!visible.fresh(now:now.addingTimeInterval(300)))
        precondition(!visible.fresh(now:now.addingTimeInterval(-1)))
        for invalid:Any in [-1,true,"2",2.5,NSNull()] { precondition(ProfileVisits(["count":invalid],canSeePeople:true) == nil) }
        precondition(!ProfileAccess(["membershipTier":"gold","verifiedMembershipTier":"free"]).valid())
        precondition(!ProfileAccess(["membershipTier":"gold","verifiedTierExpiresAt":"oops"]).valid())
        let expires = ProfileAccess(["verifiedMembershipTier":"diamond","verifiedTierExpiresAt":"2023-11-14T22:13:21.000Z"])
        precondition(expires.valid(now:now) && !expires.valid(now:now.addingTimeInterval(1)))
        let a = Moment(["id":"a","userId":"me","createdAt":"2026-12-25T17:00:00.010Z"])
        let b = Moment(["id":"b","userId":"me","createdAt":"2026-12-25T16:59:59Z"])
        let other = Moment(["id":"a","userId":"x"]), c = Moment(["id":"c","userId":"me"])
        var report: Object = ["momentId":"a","viewCount":3,"viewersLocked":false,
                              "viewers":[["uid":"an","name":"An"],["userId":"an"],["userId":"minh"],["uid":""]],
                              "reactions":[["id":"event","userId":"an","reaction":"❤️"]]]
        let activity = MomentReport(report,photo:a,owner:"me",canReadViewers:true)!
        precondition(activity.count == 3 && activity.viewers?.map({ $0.person.id }) == ["an","minh"])
        precondition(activity.reactions.first?.person.id == "an" && activity.reactions.first?.emoji == "❤️")
        precondition(MomentReport(report,photo:a,owner:"me",canReadViewers:false)?.viewers == nil)
        precondition(MomentReport(report,photo:other,owner:"me",canReadViewers:true) == nil)
        precondition(MomentReport(report,photo:c,owner:"me",canReadViewers:true) == nil)
        for lock: Any in [true,NSNull(),0,"false"] {
            report["viewersLocked"] = lock
            let locked = MomentReport(report,photo:a,owner:"me",canReadViewers:true)!
            precondition(locked.viewers == nil && locked.reactions.count == 1)
        }
        report["viewCount"] = -1
        precondition(MomentReport(report,photo:a,owner:"me",canReadViewers:true) == nil)
        let album = ProfileAlbum([other,a,b,c,b],owner:"me")
        let pins = ProfilePins.read(["b","b","","missing"])
        precondition(ProfilePins.toggle(pins,owner:"me",moment:other) == pins)
        precondition(ProfilePins.toggle(pins,owner:"me",moment:b) == ["missing"])
        precondition(ProfilePins.toggle(pins,owner:"me",moment:a) == ["a","b","missing"])
        precondition(ProfilePins.toggle(["b","c","d","e"],owner:"me",moment:a).count == 4)
        precondition(album.days == ["2026-12-26","2026-12-25"])
        precondition(album.visible(.date,pins:pins,day:album.days.first) == [a])
        precondition(album.visible(.date,pins:pins,day:nil).isEmpty)
        precondition(album.visible(.pinned,pins:pins,day:nil) == [b])
        precondition(album.visible(.all,pins:pins,day:nil) == [b,a,c])
        precondition(album.missing(pins) == ["missing"])
        print("Profile access, viewer privacy, paging, pin limits, date and owner filters passed")
    }
}
