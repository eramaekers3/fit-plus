import HealthKit
import SwiftUI
import WatchConnectivity
import WatchKit

@main
struct FitWatchApp: App {
    @WKApplicationDelegateAdaptor(Delegate.self) private var delegate
    @StateObject private var store = Store.shared
    var body: some Scene { WindowGroup { Root().environmentObject(store).themed(store.theme, .dark) } }
}

final class Delegate: NSObject, WKApplicationDelegate {
    func applicationDidFinishLaunching() { _ = Store.shared }
    // Your iPhone started a workout.
    func handle(_ config: HKWorkoutConfiguration) { Task { @MainActor in await Store.shared.record() } }
}

@MainActor
final class Store: NSObject, ObservableObject {
    static let shared = Store()

    @Published private(set) var board = Board() { didSet { UserDefaults.standard.set(try? Board.encoder.encode(board), forKey: "board") } }
    /// The look picked on the iPhone.
    @Published private(set) var theme = Theme.saved
    @Published private(set) var heart: Int?
    @Published private(set) var calories = 0
    @Published private(set) var recording = false

    private let health = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var bell: Task<Void, Never>?

    override init() {
        super.init()
        #if DEBUG
        if let demo = ProcessInfo.processInfo.environment["PLUS_DEMO"] {
            let bench = Workout.Item(key: "b", name: "Bench press", kind: "main", sets: 4, reps: 6, w: 185, bw: false, step: 5, rest: 150, ss: nil, rir: 2, unit: "reps", log: [Workout.Done(id: "1"), Workout.Done(id: "2")])
            func more(_ key: String, _ name: String, _ sets: Int, _ reps: Int, _ w: Double, done: Int = 0) -> Workout.Item {
                Workout.Item(key: key, name: name, kind: "acc", sets: sets, reps: reps, w: w, bw: false, step: 5, rest: 90, ss: nil, rir: 1, unit: "reps", log: (0..<done).map { Workout.Done(id: "\(key)\($0)", w: w, reps: reps, rir: 1) })
            }
            board.take(Workout(id: "demo", title: "Upper", items: [more("a", "Broad jump", 2, 3, 0, done: 2), bench, more("c", "Hip thrust", 3, 10, 205), more("d", "One-arm dumbbell row", 3, 12, 65), more("e", "Leg press", 3, 12, 270)]))
            if demo == "moved" { board.pick("d") }
            theme.font = "fraunces"
            heart = 128
            calories = 214
            recording = true
            if demo == "rest" { board.rest = Rest(ends: Date(timeIntervalSinceNow: 84), total: 150) }
            return
        }
        #endif
        if let data = UserDefaults.standard.data(forKey: "board"), let saved = try? Board.decoder.decode(Board.self, from: data) { board = saved }
        WCSession.default.delegate = self
        WCSession.default.activate()
        // If the app was closed mid-workout, pick the recording back up.
        if board.workout != nil { Task { await recover() } }
    }

    // MARK: Sets

    func log(rir: Int?) {
        guard let set = board.log(rir: rir), let data = try? Board.encoder.encode(set) else { return }
        WKInterfaceDevice.current().play(.success)
        send(["set": data])
        ringAfterRest()
    }
    func set(reps: Int) { board.reps = max(1, reps) }
    func set(weight: Double) { board.weight = max(0, weight) }
    /// Go to an exercise. A rest keeps running: it's time to walk over there.
    func pick(_ key: String) {
        guard key != board.current?.key else { return }
        board.pick(key)
        WKInterfaceDevice.current().play(.click)
        send(["pick": key])
    }

    func changeRest(_ by: Double?) {
        if let by, var rest = board.rest { rest.ends.addTimeInterval(by); rest.total += by; board.rest = rest } else { board.rest = nil }
        send(["rest": board.rest?.ends.timeIntervalSince1970 ?? 0, "total": board.rest?.total ?? 0])
        ringAfterRest()
    }

    private func ringAfterRest() {
        bell?.cancel()
        guard let ends = board.rest?.ends, ends > Date() else { return }
        bell = Task {
            try? await Task.sleep(for: .seconds(ends.timeIntervalSinceNow))
            guard !Task.isCancelled else { return }
            WKInterfaceDevice.current().play(.notification)
            board.rest = nil
        }
    }

    /// Right away if the phone's nearby, and queued either way: it arrives whenever they next connect.
    private func send(_ info: [String: Any]) {
        let phone = WCSession.default
        if phone.isReachable { phone.sendMessage(info, replyHandler: nil) }
        // A rest change, or where you are, is only worth telling now.
        if info["rest"] == nil, info["pick"] == nil { phone.transferUserInfo(info) }
    }

    fileprivate func fromPhone(_ context: [String: Any]) {
        if let next = (context["theme"] as? Data).flatMap({ Theme($0) }), next != theme {
            theme = next
            next.save()
        }
        let next = (context["workout"] as? Data).flatMap { try? Board.decoder.decode(Workout.self, from: $0) }
        let had = board.workout?.id
        board.take(next, got: context["got"] as? [String] ?? [])
        // Sets still on their way to the phone mean this watch knows best about the rest.
        if board.mine.isEmpty {
            let rest = (context["rest"] as? Data).flatMap { try? Board.decoder.decode(Rest.self, from: $0) }
            board.rest = rest.flatMap { $0.ends > Date() ? $0 : nil }
            ringAfterRest()
        }
        if next == nil, had != nil { Task { await finish() } }
    }

    // MARK: Heart rate and calories

    func record() async {
        guard !recording, HKHealthStore.isHealthDataAvailable() else { return }
        recording = true
        do {
            try await health.requestAuthorization(toShare: [.workoutType()], read: [HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned)])
            let config = HKWorkoutConfiguration()
            config.activityType = .traditionalStrengthTraining
            config.locationType = .indoor
            let session = try HKWorkoutSession(healthStore: health, configuration: config)
            follow(session)
            builder?.dataSource = HKLiveWorkoutDataSource(healthStore: health, workoutConfiguration: config)
            let start = Date()
            session.startActivity(with: start)
            try await builder?.beginCollection(at: start)
            markRecorded()
        } catch {
            session?.end()
            session = nil
            builder = nil
            recording = false
        }
    }
    private func recover() async {
        guard let session = try? await health.recoverActiveWorkoutSession() else { return }
        follow(session)
        recording = true
        markRecorded()
    }
    private func follow(_ session: HKWorkoutSession) {
        self.session = session
        builder = session.associatedWorkoutBuilder()
        builder?.delegate = self
    }
    /// So the phone doesn't save the same workout to Health.
    private func markRecorded() { if let id = board.workout?.id { send(["recording": id]) } }

    func finish() async {
        bell?.cancel()
        guard let session, let builder else { recording = false; return }
        self.session = nil
        self.builder = nil
        let end = Date()
        session.end()
        try? await builder.endCollection(at: end)
        _ = try? await builder.finishWorkout()
        recording = false
        heart = nil
        calories = 0
        WKInterfaceDevice.current().play(.success)
    }

    fileprivate func measured(heart: Double?, calories: Double?) {
        if let heart { self.heart = Int(heart.rounded()) }
        if let calories { self.calories = Int(calories.rounded()) }
    }
}

extension Store: HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutBuilder(_ builder: HKLiveWorkoutBuilder, didCollectDataOf types: Set<HKSampleType>) {
        let heart = builder.statistics(for: HKQuantityType(.heartRate))?.mostRecentQuantity()?.doubleValue(for: .count().unitDivided(by: .minute()))
        let calories = builder.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
        Task { @MainActor in self.measured(heart: heart, calories: calories) }
    }
    nonisolated func workoutBuilderDidCollectEvent(_ builder: HKLiveWorkoutBuilder) {}
}

extension Store: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        let context = session.receivedApplicationContext
        if !context.isEmpty { Task { @MainActor in self.fromPhone(context) } }
    }
    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) { Task { @MainActor in self.fromPhone(context) } }
}
