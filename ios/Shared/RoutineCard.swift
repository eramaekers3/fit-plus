import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// The stretch you're on and how long to hold it.
struct RoutineCard: View {
    @Environment(\.paint) private var paint
    let kind: String
    let state: RoutineAttributes.ContentState
    /// The step ran out and nothing newer came: iOS closed the app. Shows what's still true.
    let over: Bool

    private var word: String { kind == "warm" ? "Warm-up" : "Stretch" }

    var body: some View {
        if state.finished { titles("\(word) done", state.line) }
        else if over, state.pausedLeft == nil { lost }
        else { step }
    }

    private func titles(_ a: String, _ b: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(a).font(paint.title(18)).lineLimit(1).minimumScaleFactor(0.75)
            Text(b).font(paint.body(14)).foregroundStyle(paint.muted.color).lineLimit(1).minimumScaleFactor(0.85)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var lost: some View {
        HStack {
            titles("\(word) in progress", "Open fit+ to catch up")
            RoutineClock(from: state.start, to: state.allEnds, size: 30)
        }
    }

    private var step: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                titles(state.name, state.pausedLeft == nil ? state.line : "Paused")
                VStack(alignment: .trailing, spacing: 0) {
                    RoutineClock(from: state.start, to: state.ends, left: state.pausedLeft, size: 28)
                    Text("\(state.number) of \(state.count)").font(paint.body(12)).foregroundStyle(paint.muted.color).monospacedDigit()
                }
            }
            bar.tint(state.hold ? paint.tint : paint.muted.color)
            HStack(spacing: 8) {
                Button(intent: RoutineGo(step: state.step - 1)) { Image(systemName: "backward.fill") }
                    .buttonStyle(Round(size: 40)).disabled(state.step == 0).opacity(state.step == 0 ? 0.4 : 1).accessibilityLabel("Back")
                Button(intent: RoutinePause(on: state.pausedLeft == nil)) { Text(state.pausedLeft == nil ? "Pause" : "Resume") }
                    .buttonStyle(PillButton(main: true, height: 40))
                Button(intent: RoutineGo(step: state.step + 1)) { Image(systemName: "forward.fill") }
                    .buttonStyle(Round(size: 40)).accessibilityLabel("Skip")
            }
        }
    }

    @ViewBuilder private var bar: some View {
        if let left = state.pausedLeft {
            let all = max(1, state.ends.timeIntervalSince(state.start))
            ProgressView(value: min(1, max(0, 1 - left / all)))
        } else {
            ProgressView(timerInterval: state.start...state.ends, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
        }
    }
}

/// Counts down by itself; stands still while paused.
struct RoutineClock: View {
    @Environment(\.paint) private var paint
    let from: Date
    let to: Date
    var left: Double?
    let size: CGFloat
    var body: some View {
        Group {
            if let left {
                let s = Int(left.rounded(.up))
                Text("\(s / 60):\(String(format: "%02d", s % 60))")
            } else { Text(timerInterval: from...max(from, to), countsDown: true) }
        }
        .font(paint.clock(size)).minimumScaleFactor(0.55).lineLimit(1).multilineTextAlignment(.trailing).frame(maxWidth: size * 3, alignment: .trailing)
    }
}

#if DEBUG
struct RoutinePreview: View {
    private func state(_ name: String, _ line: String, hold: Bool = true, step: Int = 7, paused: Double? = nil, finished: Bool = false) -> RoutineAttributes.ContentState {
        .init(step: step, name: name, line: line, hold: hold, number: 3, count: 8, start: Date(timeIntervalSinceNow: -12), ends: Date(timeIntervalSinceNow: 33), allEnds: Date(timeIntervalSinceNow: 260), pausedLeft: paused, finished: finished)
    }
    private func card(_ s: RoutineAttributes.ContentState, _ t: Theme, over: Bool = false) -> some View {
        RoutineCard(kind: "stretch", state: s, over: over).padding(.horizontal, 16).padding(.vertical, 14).themed(t).background { Backdrop(theme: t) }.clipShape(RoundedRectangle(cornerRadius: 26))
    }
    var body: some View {
        VStack(spacing: 10) {
            card(state("Half-kneeling hip flexor", "Side 1 · then side 2"), CardPreview.mine)
            card(state("Lying hamstring", "Get ready · 45s each side", hold: false), CardPreview.light)
            card(state("Figure four", "", paused: 21), CardPreview.mine)
            RoutineCard(kind: "stretch", state: state("Child’s pose", "Hold · last one"), over: false).padding(16).themed(CardPreview.mine, .dark).background(.black, in: RoundedRectangle(cornerRadius: 40))
            card(state("", "8 stretches · 6 min", finished: true), CardPreview.mine)
            card(state("", ""), CardPreview.mine, over: true)
        }
        .frame(width: 362)
        .fixedSize()
        .scaleEffect(0.85)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(white: 0.35))
    }
}
#endif
