import ActivityKit
import HealthKit
import UIKit
import WatchConnectivity

/// Keeps the page, the Lock Screen and the watch on the same workout.
///
/// The page describes the workout. A set logged from the Lock Screen or the watch lands here first and
/// is kept until the page has saved it, so nothing is lost while fit+ is closed.
@MainActor
final class WorkoutHub: NSObject {
    static let shared = WorkoutHub()

    private var board = Board() { didSet { if board != oldValue { save("board", board) } } }
    /// Sets the page has saved, so the watch can stop holding on to them.
    private var got: [String] = [] { didSet { UserDefaults.standard.set(got, forKey: "hub.got") } }
    /// The rest was changed out here and the page doesn't know yet.
    private var restChanged = false { didSet { UserDefaults.standard.set(restChanged, forKey: "hub.rest") } }
    private var ring = true { didSet { UserDefaults.standard.set(ring, forKey: "hub.ring") } }
    private var activity: Activity<WorkoutAttributes>? {
        Activity<WorkoutAttributes>.activities.first { $0.activityState == .active || $0.activityState == .stale }
    }

    func install(on web: Web) {
        if let data = UserDefaults.standard.data(forKey: "hub.board"), let saved = try? Board.decoder.decode(Board.self, from: data) { board = saved }
        got = UserDefaults.standard.stringArray(forKey: "hub.got") ?? []
        restChanged = UserDefaults.standard.bool(forKey: "hub.rest")
        ring = UserDefaults.standard.object(forKey: "hub.ring") as? Bool ?? true

        web.on("workout.board") { args in await self.fromPage(args); return nil }
        web.on("workout.pending") { _ in self.pending() }
        web.on("workout.got") { args in
            let ids = args["ids"] as? [String] ?? []
            self.got = Array((self.got + ids).suffix(80))
            self.board.mine.removeAll { ids.contains($0.id) }
            self.restChanged = false
            return nil
        }
        LiveWorkout.log = { key, set, rir in await self.logFromLockScreen(key, set, rir) }
        LiveWorkout.changeReps = { by in
            self.board.reps = max(1, self.board.nextReps + by)
            await self.show()
        }
        LiveWorkout.changeRest = { by in await self.changeRest(by) }

        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    // MARK: The page

    private func fromPage(_ args: [String: Any]) async {
        ring = args["ring"] as? Bool ?? true
        var next: Workout?
        if let json = args["workout"] as? [String: Any], let data = try? JSONSerialization.data(withJSONObject: json) {
            next = try? JSONDecoder().decode(Workout.self, from: data)
        }
        let isNew = next != nil && next?.id != board.workout?.id
        board.take(next, got: got)
        if !restChanged {
            if let rest = args["rest"] as? [String: Any], let ends = rest["ends"] as? Double, let total = rest["total"] as? Double {
                board.rest = Rest(ends: Date(timeIntervalSince1970: ends / 1000), total: total)
            } else { board.rest = nil }
        }
        await show()
        tellWatch()
        if isNew, args["fresh"] as? Bool == true { openOnWatch() }
    }

    private func pending() -> [String: Any] {
        let sets = (try? Board.encoder.encode(board.mine)).flatMap { try? JSONSerialization.jsonObject(with: $0) } ?? []
        var out: [String: Any] = ["sets": sets]
        if restChanged { out["rest"] = board.rest.map { ["ends": $0.ends.timeIntervalSince1970 * 1000, "total": $0.total] } ?? NSNull() }
        return out
    }

    // MARK: Logging out here

    private func logFromLockScreen(_ key: String, _ set: Int, _ rir: Int?) async {
        // A second tap before the button changed is not a second set.
        guard let item = board.current, item.key == key, board.count(item) + 1 == set, board.log(rir: rir) != nil else { return await show() }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        await changed()
    }

    private func changeRest(_ by: Double?) async {
        if let by, var rest = board.rest, rest.ends > Date() {
            rest.ends.addTimeInterval(by)
            rest.total += by
            board.rest = rest
        } else { board.rest = nil }
        await changed()
    }

    private func changed() async {
        restChanged = true
        await show()
        await ringAfterRest()
        tellWatch()
        Web.shared.deliver(["type": "workout"])
    }

    /// The same notification the page sets, so whichever is newer replaces the other.
    private func ringAfterRest() async {
        let center = UNUserNotificationCenter.current()
        guard ring, let rest = board.rest, rest.ends > Date() else { return center.removePendingNotificationRequests(withIdentifiers: ["rest"]) }
        let next = board.current.map { "\($0.name) · \(board.setLabel.lowercased())" }
        try? await Notices.show(id: "rest", title: next == nil ? "Finish workout" : "Next set", body: next ?? "Last set done", url: "/#train", after: rest.ends.timeIntervalSinceNow)
    }

    // MARK: Lock Screen and Dynamic Island

    /// A new look: draws the card again, and sends it to the watch.
    func restyle() async {
        await show()
        tellWatch()
    }

    private func show() async {
        guard let workout = board.workout else {
            for a in Activity<WorkoutAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
            return
        }
        let item = board.current
        let resting = board.rest.flatMap { $0.ends > Date() ? $0 : nil }
        let state = WorkoutAttributes.ContentState(
            key: item?.key ?? "", name: item?.name ?? "Workout done", setNumber: item.map { board.count($0) + 1 } ?? 0, setLabel: board.setLabel, target: board.target,
            jump: item?.jump ?? false, aim: item?.rir, canLog: board.canLog, finished: item == nil, done: board.setsDone, total: board.setsTotal,
            restStart: resting?.start, restEnds: resting?.ends, theme: ThemeBridge.now
        )
        // Goes stale the moment the rest is over, which is what brings the set back up without the app running.
        let content = ActivityContent(state: state, staleDate: resting?.ends)
        if let activity {
            await activity.update(content)
        } else if UIApplication.shared.applicationState != .background, ActivityAuthorizationInfo().areActivitiesEnabled {
            _ = try? Activity.request(attributes: WorkoutAttributes(title: workout.title), content: content)
        }
    }

    // MARK: The watch

    private func tellWatch() {
        let session = WCSession.default
        guard session.activationState == .activated, session.isWatchAppInstalled else { return }
        var context: [String: Any] = ["got": got, "sent": Date().timeIntervalSince1970]
        context["theme"] = ThemeBridge.now.data
        if let merged = board.merged, let data = try? Board.encoder.encode(merged) { context["workout"] = data }
        if let rest = board.rest, let data = try? Board.encoder.encode(rest) { context["rest"] = data }
        try? session.updateApplicationContext(context)
    }

    /// Starting a workout here opens fit+ on your wrist.
    private func openOnWatch() {
        guard WCSession.default.activationState == .activated, WCSession.default.isWatchAppInstalled else { return }
        let config = HKWorkoutConfiguration()
        config.activityType = .traditionalStrengthTraining
        config.locationType = .indoor
        Task { try? await HKHealthStore().startWatchApp(toHandle: config) }
    }

    private func fromWatch(_ info: [String: Any]) async {
        if let id = info["recording"] as? String { UserDefaults.standard.set(id, forKey: "watch.recorded") }
        if let data = info["set"] as? Data, let set = try? Board.decoder.decode(LoggedSet.self, from: data), !got.contains(set.id), board.add(set) { await changed() }
        if let key = info["pick"] as? String, board.workout?.items.contains(where: { $0.key == key }) == true {
            board.pick(key)
            await show()
        }
        if let rest = info["rest"] as? Double {
            let next = rest > 0 ? Rest(ends: Date(timeIntervalSince1970: rest), total: info["total"] as? Double ?? 90) : nil
            if next != board.rest { board.rest = next; await changed() }
        }
    }

    private func save(_ name: String, _ value: some Encodable) { UserDefaults.standard.set(try? Board.encoder.encode(value), forKey: "hub.\(name)") }
}

extension WorkoutHub: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) { Task { @MainActor in self.tellWatch() } }
    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}
    nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }
    nonisolated func sessionWatchStateDidChange(_ session: WCSession) { Task { @MainActor in self.tellWatch() } }
    nonisolated func session(_ session: WCSession, didReceiveUserInfo info: [String: Any]) { Task { @MainActor in await self.fromWatch(info) } }
    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { Task { @MainActor in await self.fromWatch(message) } }
}
