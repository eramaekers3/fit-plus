import ActivityKit
import AppIntents
import Foundation

struct WorkoutAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var key: String
        var name: String
        var setNumber: Int
        var setLabel: String
        var target: String
        var jump: Bool
        /// Reps to aim to have left, highlighted.
        var aim: Int?
        var canLog: Bool
        var finished: Bool
        var done: Int
        var total: Int
        /// Resting until then.
        var restStart: Date?
        var restEnds: Date?
        /// The app's look when it was last updated.
        var theme: Theme?
    }
    var title: String
}

/// What the buttons do. The app fills these in; the buttons run there, without opening it.
@MainActor
enum LiveWorkout {
    static var log: ((_ key: String, _ set: Int, _ rir: Int?) async -> Void)?
    static var changeReps: ((Int) async -> Void)?
    /// Seconds to add; nil skips the rest.
    static var changeRest: ((Double?) async -> Void)?
}

struct LogSet: LiveActivityIntent {
    static let title: LocalizedStringResource = "Log set"
    static let isDiscoverable = false
    @Parameter(title: "Exercise") var key: String
    @Parameter(title: "Set") var set: Int
    @Parameter(title: "Reps left") var rir: Int
    init() {}
    init(key: String, set: Int, rir: Int) { self.key = key; self.set = set; self.rir = rir }
    @MainActor func perform() async throws -> some IntentResult { await LiveWorkout.log?(key, set, rir < 0 ? nil : rir); return .result() }
}
struct ChangeReps: LiveActivityIntent {
    static let title: LocalizedStringResource = "Change reps"
    static let isDiscoverable = false
    @Parameter(title: "By") var by: Int
    init() {}
    init(by: Int) { self.by = by }
    @MainActor func perform() async throws -> some IntentResult { await LiveWorkout.changeReps?(by); return .result() }
}
struct AddRest: LiveActivityIntent {
    static let title: LocalizedStringResource = "Add 30 seconds"
    static let isDiscoverable = false
    @MainActor func perform() async throws -> some IntentResult { await LiveWorkout.changeRest?(30); return .result() }
}
struct SkipRest: LiveActivityIntent {
    static let title: LocalizedStringResource = "Skip rest"
    static let isDiscoverable = false
    @MainActor func perform() async throws -> some IntentResult { await LiveWorkout.changeRest?(nil); return .result() }
}
