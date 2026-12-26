import ActivityKit
import AppIntents
import SwiftUI

enum Look {
    static let tint = Color(red: 1, green: 0.81, blue: 0.36)
    static let onTint = Color(red: 0.08, green: 0.08, blue: 0.1)
    static let background = Color(red: 0.149, green: 0.149, blue: 0.141)
}

extension WorkoutAttributes.ContentState {
    func isResting(over: Bool) -> Bool { restEnds != nil && !over }
}

/// Your set, or your rest.
struct WorkoutCard: View {
    let state: WorkoutAttributes.ContentState
    let over: Bool

    var body: some View {
        if state.isResting(over: over), let start = state.restStart, let end = state.restEnds { rest(start, end) }
        else if state.finished { title("All sets done", "Finish in fit+") }
        else { set }
    }

    private func title(_ a: String, _ b: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(a).font(.headline).lineLimit(1)
            Text(b).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var set: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                title(state.name, state.setLabel)
                Button(intent: ChangeReps(by: -1)) { Image(systemName: "minus") }.buttonStyle(Round()).accessibilityLabel("One rep less")
                Text(state.target).font(.system(.title3, design: .rounded).weight(.bold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7).layoutPriority(1)
                Button(intent: ChangeReps(by: 1)) { Image(systemName: "plus") }.buttonStyle(Round()).accessibilityLabel("One rep more")
            }
            if !state.canLog {
                Text("Pick a starting weight in fit+").font(.subheadline).foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 40)
            } else if state.jump {
                Button(intent: LogSet(key: state.key, set: state.setNumber, rir: -1)) { Text("Log set") }.buttonStyle(Chip(main: true))
            } else {
                // One tap logs the set, with how many reps you had left.
                HStack(spacing: 6) {
                    ForEach(0..<5) { r in
                        Button(intent: LogSet(key: state.key, set: state.setNumber, rir: r)) {
                            VStack(spacing: 0) {
                                Text(r == 4 ? "4+" : "\(r)").font(.system(.body, design: .rounded).weight(.bold))
                                Text("left").font(.system(size: 10))
                            }
                        }
                        .buttonStyle(Chip(main: aims(r)))
                        .accessibilityLabel("Log set, \(r == 4 ? "4 or more" : "\(r)") reps left")
                    }
                }
            }
        }
    }

    // The page highlights a range: 1 means 1–2, 2 means 2–3.
    private func aims(_ r: Int) -> Bool { state.aim.map { r == $0 || (($0 == 1 || $0 == 2) && r == $0 + 1) } ?? false }

    private func rest(_ start: Date, _ end: Date) -> some View {
        VStack(spacing: 10) {
            HStack {
                title("Rest", state.finished ? "Last set done" : "Next: \(state.name) · \(state.target)")
                Text(timerInterval: start...end, countsDown: true)
                    .font(.system(size: 34, weight: .bold, design: .rounded)).monospacedDigit().multilineTextAlignment(.trailing).frame(maxWidth: 100, alignment: .trailing)
            }
            ProgressView(timerInterval: start...end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() }).tint(Look.tint)
            HStack(spacing: 8) {
                Button(intent: AddRest()) { Text("+30 s") }.buttonStyle(Chip())
                Button(intent: SkipRest()) { Text("Skip rest") }.buttonStyle(Chip(main: true))
            }
        }
    }
}

private struct Chip: ButtonStyle {
    var main = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 42)
            .foregroundStyle(main ? Color(red: 0.11, green: 0.08, blue: 0.03) : .white)
            .background(main ? Look.tint : Color(white: 0.24), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}
private struct Round: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.weight(.bold)).frame(width: 34, height: 34).background(Color(white: 0.24), in: Circle()).opacity(configuration.isPressed ? 0.6 : 1)
    }
}

#if DEBUG
struct CardPreview: View {
    static let demo = WorkoutAttributes.ContentState(key: "b", name: "Bench press", setNumber: 3, setLabel: "Set 3 of 4", target: "185 lb × 6", jump: false, aim: 2, canLog: true, finished: false, done: 9, total: 18)
    static let rest = WorkoutAttributes.ContentState(key: "b", name: "Bench press", setNumber: 3, setLabel: "Set 3 of 4", target: "185 lb × 6", jump: false, aim: 2, canLog: true, finished: false, done: 9, total: 18, restStart: Date(timeIntervalSinceNow: -66), restEnds: Date(timeIntervalSinceNow: 84))
    var body: some View {
        VStack(spacing: 24) {
            WorkoutCard(state: Self.demo, over: false).padding(16).background(Look.background, in: RoundedRectangle(cornerRadius: 26))
            WorkoutCard(state: Self.rest, over: false).padding(16).background(.black, in: RoundedRectangle(cornerRadius: 40))
            FitFace(entry: FitEntry(date: .now, snap: .sample), family: .systemMedium).frame(width: 332, height: 138).padding(16).background(Look.background, in: RoundedRectangle(cornerRadius: 26))
            HStack(spacing: 24) {
                FitFace(entry: FitEntry(date: .now, snap: .sample), family: .systemSmall).frame(width: 138, height: 138).padding(16).background(Look.background, in: RoundedRectangle(cornerRadius: 26))
                FitFace(entry: FitEntry(date: .now, snap: .sample), family: .accessoryRectangular).frame(width: 160, height: 66)
            }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(white: 0.35))
        .environment(\.colorScheme, .dark)
    }
}
#endif
