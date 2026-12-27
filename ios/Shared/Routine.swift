import Foundation

/// The stretch or warm-up that's playing, as the page describes it (src/lib/liveRoutine.js).
/// It runs on the real clock: where you are is worked out from when it started, so nothing drifts.
struct Routine: Codable, Equatable {
    struct Step: Codable, Equatable {
        var name: String
        /// "Side 1 · then side 2"
        var line: String
        /// Holding or moving, as opposed to getting ready.
        var hold: Bool
        var secs: Double
        /// Which stretch it belongs to, from 0.
        var i: Int
        /// The notification for when it starts.
        var title: String
        var body: String
    }
    var id: String
    var kind: String
    var steps: [Step]
    var count: Int
    var doneTitle: String
    var doneBody: String
    /// When the first step began, moved by pauses and skips.
    var start: Date
    var pausedAt: Date?
    /// Goes up with every change made outside the page, so an older word from the page can't undo one.
    var rev: Int

    var total: Double { steps.reduce(0) { $0 + $1.secs } }
    func offset(_ k: Int) -> Double { steps.prefix(k).reduce(0) { $0 + $1.secs } }
    func starts(_ k: Int) -> Date { start.addingTimeInterval(offset(k)) }
    func ends(_ k: Int) -> Date { starts(k + 1) }

    // A hair of slack: a timer may fire just before the second it was set for.
    private func elapsed(_ now: Date) -> Double { (pausedAt ?? now).timeIntervalSince(start) + 0.05 }
    func finished(_ now: Date = Date()) -> Bool { steps.isEmpty || elapsed(now) >= total }
    func index(_ now: Date = Date()) -> Int {
        var k = 0, t = 0.0
        let at = elapsed(now)
        while k + 1 < steps.count, t + steps[k].secs <= at { t += steps[k].secs; k += 1 }
        return k
    }

    /// Goes to the start of a step; past the last one finishes.
    mutating func go(_ k: Int, _ now: Date = Date()) {
        rev += 1
        if k >= steps.count { start = now.addingTimeInterval(-total); pausedAt = nil; return }
        start = now.addingTimeInterval(-offset(max(0, k)))
        if pausedAt != nil { pausedAt = now }
    }
    mutating func pause(_ on: Bool, _ now: Date = Date()) {
        guard on != (pausedAt != nil) else { return }
        rev += 1
        if let at = pausedAt { start.addTimeInterval(now.timeIntervalSince(at)); pausedAt = nil } else { pausedAt = now }
    }

    /// What's still to come, for notifications: each step's start, then the end.
    func notes(_ now: Date = Date()) -> [(at: Date, title: String, body: String)] {
        guard pausedAt == nil, !finished(now) else { return [] }
        let ahead = steps.indices.filter { starts($0) > now }.map { (at: starts($0), title: steps[$0].title, body: steps[$0].body) }
        return ahead + [(at: start.addingTimeInterval(total), title: doneTitle, body: doneBody)]
    }
}
