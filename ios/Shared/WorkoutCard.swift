import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

extension WorkoutAttributes.ContentState {
    func isResting(over: Bool) -> Bool { restEnds != nil && !over }
}

/// Your set, or your rest.
struct WorkoutCard: View {
    @Environment(\.paint) private var paint
    let state: WorkoutAttributes.ContentState
    let over: Bool

    var body: some View {
        if state.isResting(over: over), let start = state.restStart, let end = state.restEnds { rest(start, end) }
        else if state.finished { title("All sets done", "Finish in fit+") }
        else { set }
    }

    private func title(_ a: String, _ b: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(a).font(paint.title(18)).lineLimit(1).minimumScaleFactor(0.75)
            Text(b).font(paint.body(14)).foregroundStyle(paint.muted.color).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var set: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                title(state.name, state.setLabel)
                Button(intent: ChangeReps(by: -1)) { Image(systemName: "minus") }.buttonStyle(Round()).accessibilityLabel("One rep less")
                Text(state.target).font(paint.body(19, strong: true)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7).layoutPriority(1)
                Button(intent: ChangeReps(by: 1)) { Image(systemName: "plus") }.buttonStyle(Round()).accessibilityLabel("One rep more")
            }
            if !state.canLog {
                Text("Pick a starting weight in fit+").font(paint.body(14)).foregroundStyle(paint.muted.color).frame(maxWidth: .infinity, minHeight: 40)
            } else if state.jump {
                Button(intent: LogSet(key: state.key, set: state.setNumber, rir: -1)) { Text("Log set") }.buttonStyle(PillButton(main: true, height: 42))
            } else {
                // One tap logs the set, with how many reps you had left.
                HStack(spacing: 6) {
                    ForEach(0..<5) { r in
                        Button(intent: LogSet(key: state.key, set: state.setNumber, rir: r)) {
                            VStack(spacing: 0) {
                                Text(r == 4 ? "4+" : "\(r)").font(paint.title(18))
                                Text("left").font(paint.body(10))
                            }
                        }
                        .buttonStyle(LeftChip(color: LeftChip.colors[r], aim: aims(r)))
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
                    .font(paint.clock(32)).minimumScaleFactor(0.55).lineLimit(1).multilineTextAlignment(.trailing).frame(maxWidth: 100, alignment: .trailing)
            }
            ProgressView(timerInterval: start...end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() }).tint(paint.tint)
            HStack(spacing: 8) {
                Button(intent: AddRest()) { Text("+30 s") }.buttonStyle(PillButton(height: 42))
                Button(intent: SkipRest()) { Text("Skip rest") }.buttonStyle(PillButton(main: true, height: 42))
            }
        }
    }
}

/// How many reps you had left, in the page's colors: coral for none, up to blue. The ones to aim for are filled.
private struct LeftChip: ButtonStyle {
    static let colors = [RGB(0xff8f7a), RGB(0xff9f4a), RGB(0x7fdca0), RGB(0x7fdca0), RGB(0x7cc4ff)]
    let color: RGB
    let aim: Bool
    func makeBody(configuration: Configuration) -> some View { Face(color: color, aim: aim, configuration: configuration) }
    private struct Face: View {
        @Environment(\.paint) private var paint
        let color: RGB
        let aim: Bool
        let configuration: ButtonStyleConfiguration
        var body: some View {
            configuration.label
                .frame(maxWidth: .infinity, minHeight: 42)
                .foregroundStyle(aim ? RGB(0x15181c).color : paint.ink.color)
                .background(aim ? color.color : color.mix(0.24, paint.surface).color, in: RoundedRectangle(cornerRadius: paint.corner(16), style: .continuous))
                .opacity(configuration.isPressed ? 0.6 : 1)
        }
    }
}
struct Round: ButtonStyle {
    var size: CGFloat = 34
    func makeBody(configuration: Configuration) -> some View { Face(size: size, configuration: configuration) }
    private struct Face: View {
        @Environment(\.paint) private var paint
        let size: CGFloat
        let configuration: ButtonStyleConfiguration
        var body: some View {
            configuration.label.font(.system(size: 15, weight: .bold)).frame(width: size, height: size).background(paint.button, in: Circle()).opacity(configuration.isPressed ? 0.6 : 1)
        }
    }
}

#if DEBUG
struct CardPreview: View {
    static let demo = WorkoutAttributes.ContentState(key: "b", name: "Bench press", setNumber: 3, setLabel: "Set 3 of 4", target: "185 lb × 6", jump: false, aim: 2, canLog: true, finished: false, done: 9, total: 18)
    static let rest = WorkoutAttributes.ContentState(key: "b", name: "Bench press", setNumber: 3, setLabel: "Set 3 of 4", target: "185 lb × 6", jump: false, aim: 2, canLog: true, finished: false, done: 9, total: 18, restStart: Date(timeIntervalSinceNow: -66), restEnds: Date(timeIntervalSinceNow: 84))
    static let mine: Theme = { var t = Theme(); t.mode = "dark"; t.font = "fraunces"; return t }()
    static let light: Theme = { var t = mine; t.mode = "light"; return t }()
    private func card(_ t: Theme) -> some View {
        WorkoutCard(state: Self.demo, over: false).padding(.horizontal, 16).padding(.vertical, 14).themed(t).background { Backdrop(theme: t) }.clipShape(RoundedRectangle(cornerRadius: 26))
    }
    private func week(_ t: Theme, _ f: WidgetFamily) -> some View {
        FitFace(entry: FitEntry(date: .now, snap: .sample), family: f).padding(16).frame(width: f == .systemMedium ? 338 : 158, height: 158).themed(t).background { Backdrop(theme: t) }.clipShape(RoundedRectangle(cornerRadius: 24))
    }
    var body: some View {
        VStack(spacing: 10) {
            card(Self.mine)
            card(Self.light)
            WorkoutCard(state: Self.rest, over: false).padding(16).themed(Self.mine, .dark).background(.black, in: RoundedRectangle(cornerRadius: 40))
            week(Self.mine, .systemMedium)
            HStack(spacing: 22) { week(Self.mine, .systemSmall); week(Self.light, .systemSmall) }
        }
        .frame(width: 362)
        .fixedSize()
        .scaleEffect(0.7) // so it all fits on a small phone
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(white: 0.35))
    }
}
#endif
