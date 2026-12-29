import ActivityKit
import AVFoundation
import UIKit
import UserNotifications

/// Plays a stretch or warm-up on the Lock Screen and in the Dynamic Island.
///
/// iOS freezes the page once the phone locks, so the clock runs here too and moves the card along.
/// Pause, back and skip out there land here first; the page picks them up when it's back.
@MainActor
final class RoutineHub {
    static let shared = RoutineHub()

    private var routine: Routine? {
        didSet { UserDefaults.standard.set(routine.flatMap { try? Board.encoder.encode($0) }, forKey: "routine") }
    }
    private var clock: Task<Void, Never>?
    private let awake = Awake()
    private var activity: Activity<RoutineAttributes>? {
        Activity<RoutineAttributes>.activities.first { $0.activityState == .active || $0.activityState == .stale }
    }

    func install(on web: Web) {
        web.on("routine.set") { args in await self.fromPage(args); return nil }
        web.on("routine.now") { _ in
            guard let r = self.routine else { return nil }
            return ["id": r.id, "rev": r.rev, "start": r.start.timeIntervalSince1970 * 1000, "paused": r.pausedAt.map { $0.timeIntervalSince1970 * 1000 } ?? NSNull()] as [String: Any]
        }
        LiveRoutine.go = { step in await self.change { $0.go(step) } }
        LiveRoutine.pause = { on in await self.change { $0.pause(on) } }

        // A button on the card can open the app again after iOS closed it: carry on from where it was.
        if let data = UserDefaults.standard.data(forKey: "routine"), let saved = try? Board.decoder.decode(Routine.self, from: data), !saved.finished() {
            routine = saved
            run()
        } else { routine = nil }
        Task { if self.routine == nil { await self.end() } else { await self.show() } }
    }

    private func fromPage(_ args: [String: Any]) async {
        #if DEBUG
        NSLog("ROUTINE from page: \(args["routine"] is [String: Any] ? "playing" : "none")")
        if let json = args["routine"] as? [String: Any], let data = try? JSONSerialization.data(withJSONObject: json) {
            do { _ = try Board.decoder.decode(Routine.self, from: data) } catch { NSLog("ROUTINE unreadable: \(error)") }
        }
        #endif
        guard let json = args["routine"] as? [String: Any], let data = try? JSONSerialization.data(withJSONObject: json),
              let next = try? Board.decoder.decode(Routine.self, from: data) else {
            routine = nil
            run()
            return await end()
        }
        if let mine = routine, mine.id == next.id {
            if mine == next { return }
            // Changed out here since the page last heard: that one counts.
            if next.rev < mine.rev { return Web.shared.deliver(["type": "routine"]) }
            routine = next
        } else {
            routine = next
            await end()
        }
        run()
        await show()
    }

    private func change(_ edit: (inout Routine) -> Void) async {
        guard var r = routine, !r.finished() else { return await show() }
        edit(&r)
        routine = r
        run()
        await show()
        await remind()
        Web.shared.deliver(["type": "routine"])
    }

    /// Moves the card along at the end of each step.
    private func run() {
        clock?.cancel()
        guard let now = routine, !now.finished() else { return awake.stop() }
        awake.start()
        clock = Task {
            if now.pausedAt != nil {
                // Left paused: stop holding the phone awake for it.
                try? await Task.sleep(for: .seconds(900))
                if !Task.isCancelled { self.awake.stop() }
                return
            }
            while !Task.isCancelled, let r = self.routine, !r.finished() {
                try? await Task.sleep(for: .seconds(max(0.05, r.ends(r.index()).timeIntervalSinceNow)))
                if Task.isCancelled { return }
                await self.show()
            }
            if !Task.isCancelled { self.awake.stop() }
        }
    }

    /// The same notifications the page sets when you leave it, moved to match a change made out here.
    private func remind() async {
        guard UIApplication.shared.applicationState != .active else { return }
        let center = UNUserNotificationCenter.current()
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix("st-") }
        center.removePendingNotificationRequests(withIdentifiers: old)
        for (i, n) in (routine?.notes() ?? []).enumerated() {
            try? await Notices.show(id: "st-\(i)", title: n.title, body: n.body, url: "/#today", after: n.at.timeIntervalSinceNow)
        }
    }

    // MARK: Lock Screen and Dynamic Island

    func restyle() async { await show() }

    private func end() async {
        for a in Activity<RoutineAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
    }

    private func show() async {
        guard let r = routine, !r.steps.isEmpty else { return }
        let k = r.index(), step = r.steps[k], done = r.finished()
        let state = RoutineAttributes.ContentState(
            step: k, name: step.name, line: done ? r.doneBody : step.line, hold: step.hold, number: step.i + 1, count: r.count,
            start: r.starts(k), ends: r.ends(k), allEnds: r.start.addingTimeInterval(r.total),
            pausedLeft: r.pausedAt.map { max(0, r.ends(k).timeIntervalSince($0)) }, finished: done, theme: ThemeBridge.now
        )
        #if DEBUG
        NSLog("ROUTINE step \(k) \(step.name) done=\(done) paused=\(r.pausedAt != nil) app=\(UIApplication.shared.applicationState.rawValue)")
        #endif
        // If iOS closes the app, the card says so a moment after the step runs out.
        let content = ActivityContent(state: state, staleDate: done || r.pausedAt != nil ? nil : r.ends(k).addingTimeInterval(4), relevanceScore: 100)
        if done {
            // "Done" stays up for a bit, unless you're looking at it in the app.
            let policy: ActivityUIDismissalPolicy = UIApplication.shared.applicationState == .active ? .immediate : .after(Date().addingTimeInterval(90))
            await activity?.end(content, dismissalPolicy: policy)
        } else if let activity {
            await activity.update(content)
        } else if UIApplication.shared.applicationState != .background, ActivityAuthorizationInfo().areActivitiesEnabled {
            do { _ = try Activity.request(attributes: RoutineAttributes(kind: r.kind), content: content) }
            catch { NSLog("ROUTINE couldn't start: \(error)") }
        }
    }

    #if DEBUG
    /// For a build's log: short steps, so it can be watched moving along with the app in the background.
    func demo() async {
        let names = ["Lying hamstring", "Figure four", "Child’s pose"]
        let steps = (0..<9).map { Routine.Step(name: names[$0 / 3], line: "Side 1 · then side 2", hold: $0 % 3 != 0, secs: 15, i: $0 / 3, title: "", body: "") }
        routine = Routine(id: "demo", kind: "stretch", steps: steps, count: 3, doneTitle: "Stretch done", doneBody: "3 stretches", start: Date(), pausedAt: nil, rev: 0)
        run()
        await show()
    }
    #endif
}

/// Keeps fit+ running while a routine plays with the phone locked, by playing silence.
/// It mixes with your music and doesn't interrupt it.
@MainActor
private final class Awake {
    private var player: AVAudioPlayer?
    private var watch: NSObjectProtocol?

    func start() {
        guard player == nil else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
        try? AVAudioSession.sharedInstance().setActive(true)
        player = try? AVAudioPlayer(data: Self.silence)
        player?.numberOfLoops = -1
        player?.play()
        // After a phone call.
        watch = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            guard note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.ended.rawValue else { return }
            MainActor.assumeIsolated {
                try? AVAudioSession.sharedInstance().setActive(true)
                _ = self?.player?.play()
            }
        }
    }

    func stop() {
        guard player != nil else { return }
        player?.stop()
        player = nil
        if let watch { NotificationCenter.default.removeObserver(watch) }
        watch = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    /// Ten seconds of nothing, as a WAV file.
    private static let silence: Data = {
        let rate: UInt32 = 8000, bytes = rate * 2 * 10
        var d = Data()
        func add<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); add(36 + bytes); d.append(contentsOf: Array("WAVEfmt ".utf8))
        add(UInt32(16)); add(UInt16(1)); add(UInt16(1)); add(rate); add(rate * 2); add(UInt16(2)); add(UInt16(16))
        d.append(contentsOf: Array("data".utf8)); add(bytes)
        d.append(Data(count: Int(bytes)))
        return d
    }()
}
