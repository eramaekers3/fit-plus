import ActivityKit
import AppIntents
import Foundation

struct RoutineAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var step: Int
        var name: String
        var line: String
        var hold: Bool
        var number: Int
        var count: Int
        var start: Date
        var ends: Date
        /// When the whole routine ends.
        var allEnds: Date
        /// Seconds left on this step, while paused.
        var pausedLeft: Double?
        var finished: Bool
        var theme: Theme?
    }
    /// "stretch" or "warm"
    var kind: String
}

/// What the buttons do. The app fills these in; the buttons run there, without opening it.
@MainActor
enum LiveRoutine {
    static var go: ((Int) async -> Void)?
    static var pause: ((Bool) async -> Void)?
}

// Both say where to end up, not "one more", so a second tap before the card changed does nothing extra.
struct RoutineGo: LiveActivityIntent {
    static let title: LocalizedStringResource = "Go to step"
    static let isDiscoverable = false
    @Parameter(title: "Step") var step: Int
    init() {}
    init(step: Int) { self.step = step }
    @MainActor func perform() async throws -> some IntentResult { await LiveRoutine.go?(step); return .result() }
}
struct RoutinePause: LiveActivityIntent {
    static let title: LocalizedStringResource = "Pause or resume"
    static let isDiscoverable = false
    @Parameter(title: "Paused") var on: Bool
    init() {}
    init(on: Bool) { self.on = on }
    @MainActor func perform() async throws -> some IntentResult { await LiveRoutine.pause?(on); return .result() }
}
