import Foundation

/// The workout you're in, as the page describes it (src/lib/liveWorkout.js).
struct Workout: Codable, Equatable {
    struct Item: Codable, Equatable, Identifiable {
        var key: String
        var name: String
        var kind: String
        var sets: Int
        var reps: Int
        var w: Double?
        var bw: Bool
        var step: Double
        var rest: Double
        var ss: String?
        /// Reps you should have left.
        var rir: Int?
        /// "reps" or "m"
        var unit: String
        var log: [Done]
        var id: String { key }
        var jump: Bool { kind == "jump" }
    }
    struct Done: Codable, Equatable {
        var id: String
        var w: Double?
        var reps: Int?
        var rir: Int?
    }
    var id: String
    var title: String
    var items: [Item]
}

/// A set logged outside the page: from the Lock Screen or the watch.
struct LoggedSet: Codable, Equatable {
    var id = UUID().uuidString.lowercased()
    var session: String
    var key: String
    var w: Double?
    var reps: Int
    var rir: Int?
    var at = Date()
}

struct Rest: Codable, Equatable {
    var ends: Date
    var total: Double
    var start: Date { ends.addingTimeInterval(-total) }
}

/// The workout plus the sets the page hasn't heard about yet. The phone and the watch each keep one.
/// Every set has an id, so one that arrives twice counts once.
struct Board: Codable, Equatable {
    var workout: Workout?
    var mine: [LoggedSet] = []
    var rest: Rest?
    /// The exercise you logged last, to stay on it (or go to its superset partner).
    var lastKey: String?
    /// The exercise you moved to yourself. It stays up next until you log a set or move again.
    var picked: String?
    /// Reps and weight you changed for the next set.
    var reps: Int?
    var weight: Double?

    /// Takes the newest description. `got` are sets it already accounts for, even if since removed.
    mutating func take(_ next: Workout?, got: [String] = []) {
        if next?.id != workout?.id { lastKey = nil; picked = nil; reps = nil; weight = nil; rest = nil }
        // A set logged on the other device: follow it there.
        let had = workout.map { w in Dictionary(w.items.map { ($0.key, count($0)) }, uniquingKeysWith: max) } ?? [:]
        if next?.id == workout?.id, let moved = next?.items.first(where: { $0.log.count > (had[$0.key] ?? $0.log.count) }) { lastKey = moved.key; picked = nil; reps = nil; weight = nil }
        workout = next
        guard let next else { mine = []; return }
        let known = Set(got).union(next.items.flatMap { $0.log.map(\.id) })
        mine.removeAll { $0.session != next.id || known.contains($0.id) }
    }

    func count(_ item: Workout.Item) -> Int { item.log.count + mine.filter { $0.key == item.key }.count }
    func left(_ item: Workout.Item) -> Bool { count(item) < item.sets }

    /// What's next, in the order the page uses: finish a superset round by round, then this exercise, then the ones after it.
    var current: Workout.Item? {
        guard let items = workout?.items else { return nil }
        if let item = items.first(where: { $0.key == picked }), left(item) { return item }
        if let i = items.firstIndex(where: { $0.key == lastKey }) {
            if let ss = items[i].ss {
                let open = items.filter { $0.ss == ss && left($0) }
                if let least = open.map(count).min(), let next = open.first(where: { count($0) == least }) { return next }
            }
            if left(items[i]) { return items[i] }
            if let next = items[(i + 1)...].first(where: left) { return next }
        }
        // Something already started, else the first one with sets left.
        return items.first { left($0) && count($0) > 0 } ?? items.first(where: left)
    }
    var setsDone: Int { (workout?.items ?? []).reduce(0) { $0 + min($1.sets, count($1)) } }
    var setsTotal: Int { (workout?.items ?? []).reduce(0) { $0 + $1.sets } }

    var nextReps: Int { reps ?? current?.reps ?? 0 }
    var nextWeight: Double? { weight ?? lastWeight ?? current?.w }
    /// A weight changed on the last set carries over, like on the page.
    private var lastWeight: Double? { mine.last { $0.key == current?.key }?.w }
    /// Needs a starting weight first.
    var canLog: Bool { current.map { $0.jump || $0.bw || nextWeight != nil } ?? false }

    mutating func pick(_ key: String) {
        guard key != current?.key else { return }
        picked = key
        reps = nil
        weight = nil
    }
    /// The nearest exercise with sets left, that many steps from the current one.
    func neighbor(_ by: Int) -> Workout.Item? {
        guard let items = workout?.items, let at = items.firstIndex(where: { $0.key == current?.key }) else { return nil }
        return by > 0 ? items[(at + 1)...].first(where: left) : items[..<at].last(where: left)
    }
    /// The sets logged for an exercise, here or on the phone.
    func sets(_ item: Workout.Item) -> [Workout.Done] {
        item.log + mine.filter { $0.key == item.key }.map { Workout.Done(id: $0.id, w: $0.w, reps: $0.reps, rir: $0.rir) }
    }

    /// Logs the current set and starts its rest. Nil when there's nothing to log.
    mutating func log(rir: Int?, at: Date = Date()) -> LoggedSet? {
        guard let workout, let item = current, canLog else { return nil }
        let set = LoggedSet(session: workout.id, key: item.key, w: nextWeight ?? (item.bw ? 0 : nil), reps: nextReps, rir: item.jump ? nil : rir, at: at)
        add(set)
        return set
    }
    /// Adds a set logged here or on the other device. False if it's already counted.
    @discardableResult mutating func add(_ set: LoggedSet) -> Bool {
        guard let item = workout?.items.first(where: { $0.key == set.key }), workout?.id == set.session, left(item),
              !mine.contains(where: { $0.id == set.id }), !item.log.contains(where: { $0.id == set.id }) else { return false }
        mine.append(set)
        lastKey = set.key
        picked = nil
        reps = nil
        weight = nil
        rest = Rest(ends: set.at.addingTimeInterval(item.rest), total: item.rest)
        return true
    }

    /// The workout with the page's sets and these together, for the other device.
    var merged: Workout? {
        guard var w = workout else { return nil }
        for i in w.items.indices {
            w.items[i].log += mine.filter { $0.key == w.items[i].key }.map { Workout.Done(id: $0.id, w: $0.w, reps: $0.reps, rir: $0.rir) }
        }
        return w
    }

    /// "Set 3 of 4"
    var setLabel: String { current.map { "Set \(count($0) + 1) of \($0.sets)" } ?? "All sets done" }
    /// "3 × 6 · 185 lb", for one you're only looking at.
    static func plan(_ item: Workout.Item) -> String {
        let reps = "\(item.sets) × \(item.reps)\(item.unit == "m" ? " m" : "")"
        return item.jump || (item.w == nil && !item.bw) ? reps : "\(reps) · \(weight(item.w, bw: item.bw))"
    }
    /// "185 lb × 6"
    var target: String {
        guard let item = current else { return "" }
        if item.jump { return "\(nextReps) jumps" }
        return "\(Self.weight(nextWeight, bw: item.bw)) × \(nextReps)\(item.unit == "m" ? " m" : "")"
    }
    static func weight(_ w: Double?, bw: Bool) -> String {
        guard let w, !(bw && w == 0) else { return bw ? "BW" : "– lb" }
        return "\(w == w.rounded() ? String(Int(w)) : String(format: "%.1f", w)) lb"
    }

    static let encoder: JSONEncoder = { let e = JSONEncoder(); e.dateEncodingStrategy = .millisecondsSince1970; return e }()
    static let decoder: JSONDecoder = { let d = JSONDecoder(); d.dateDecodingStrategy = .millisecondsSince1970; return d }()
}
