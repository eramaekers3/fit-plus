import SwiftUI

enum Look {
    static let tint = Color(red: 1, green: 0.81, blue: 0.36)
    static let onTint = Color(red: 0.11, green: 0.08, blue: 0.03)
    static let key = Color(white: 0.18)
}

struct Key: ButtonStyle {
    var main = false
    var height: CGFloat = 44
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.body, design: .rounded).weight(.semibold))
            .lineLimit(1)
            .frame(maxWidth: .infinity, minHeight: height)
            .foregroundStyle(main ? Look.onTint : .white)
            .background(main ? Look.tint : Look.key, in: RoundedRectangle(cornerRadius: min(20, height / 2), style: .continuous))
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}

struct Root: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        if store.board.workout == nil {
            VStack(spacing: 8) {
                Image(systemName: "dumbbell.fill").font(.title2).foregroundStyle(Look.tint)
                Text("Start a workout in fit+ on your iPhone and it shows up here.").multilineTextAlignment(.center)
            }
            .padding()
        } else {
            NavigationStack {
                Group {
                    if let rest = store.board.rest, rest.ends > Date() { RestView(rest: rest) }
                    else if store.board.current == nil { AllDone() }
                    else { SetView() }
                }
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { NavigationLink { Exercises() } label: { Image(systemName: "list.bullet") }.accessibilityLabel("Exercises") }
                }
            }
        }
    }
}

struct SetView: View {
    @EnvironmentObject private var store: Store
    private enum Field { case weight, reps }
    @FocusState private var field: Field?
    @State private var asking = false
    @State private var turn = 0.0

    var body: some View {
        let board = store.board
        if let item = board.current {
            VStack(spacing: 4) {
                Text(item.name).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                Text(board.setLabel).font(.footnote).foregroundStyle(.secondary)
                HStack(spacing: 4) {
                    if !item.jump {
                        // Tap one, then turn the Digital Crown.
                        value(Board.weight(board.nextWeight, bw: item.bw).replacingOccurrences(of: " lb", with: ""), .weight, "Weight")
                        Text("×").foregroundStyle(.secondary)
                    }
                    value("\(board.nextReps)", .reps, item.unit == "m" ? "Meters" : "Reps")
                }
                Heart()
                Spacer(minLength: 0)
                if !store.recording { Button("Start heart rate") { Task { await store.record() } }.font(.footnote).buttonStyle(.plain).foregroundStyle(Look.tint) }
                Button(item.jump ? "Log set" : "Done") { if item.jump { store.log(rir: nil) } else { asking = true } }
                    .buttonStyle(Key(main: true, height: 46))
                    .disabled(!board.canLog)
                    .opacity(board.canLog ? 1 : 0.4)
            }
            .sheet(isPresented: $asking) {
                RepsLeft(aim: item.rir) { rir in asking = false; store.log(rir: rir) }
            }
        }
    }

    private func value(_ text: String, _ which: Field, _ name: String) -> some View {
        Text(text)
            .font(.system(size: 36, weight: .bold, design: .rounded))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .padding(.horizontal, 6)
            .foregroundStyle(Look.tint)
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Look.tint.opacity(field == which ? 0.7 : 0), lineWidth: 2))
            .focusable()
            .focused($field, equals: which)
            .digitalCrownRotation($turn, from: -1000, through: 1000, by: 1, sensitivity: .low, isContinuous: true, isHapticFeedbackEnabled: true)
            .onChange(of: turn.rounded()) { old, new in
                let by = new - old
                guard field == which, abs(by) < 100 else { return } // it wraps around at the ends
                if which == .reps { store.set(reps: store.board.nextReps + Int(by)) }
                else { store.set(weight: (store.board.nextWeight ?? 0) + by * (store.board.current?.step ?? 5)) }
            }
            .onTapGesture { field = which }
            .accessibilityLabel("\(name) \(text)")
    }
}

/// Reps left in the tank: a tap logs the set.
struct RepsLeft: View {
    let aim: Int?
    let pick: (Int) -> Void
    var body: some View {
        VStack(spacing: 6) {
            Text("Reps left?").font(.headline)
            HStack(spacing: 6) { ForEach(0..<3) { chip($0) } }
            HStack(spacing: 6) { ForEach(3..<5) { chip($0) } }
        }
    }
    private func chip(_ r: Int) -> some View {
        Button(r == 4 ? "4+" : "\(r)") { pick(r) }
            .buttonStyle(Key(main: aim.map { r == $0 || (($0 == 1 || $0 == 2) && r == $0 + 1) } ?? false, height: 52))
            .accessibilityLabel(r == 4 ? "4 or more left" : "\(r) left")
    }
}

struct RestView: View {
    @EnvironmentObject private var store: Store
    let rest: Rest
    var body: some View {
        VStack(spacing: 4) {
            Text(timerInterval: rest.start...rest.ends, countsDown: true)
                .font(.system(size: 52, weight: .bold, design: .rounded))
                .monospacedDigit()
                .multilineTextAlignment(.center)
                .foregroundStyle(Look.tint)
            if let next = store.board.current {
                Text(next.name).font(.footnote).lineLimit(1)
                Text(store.board.target).font(.footnote).foregroundStyle(.secondary)
            } else { Text("Last set done").font(.footnote).foregroundStyle(.secondary) }
            Heart()
            Spacer(minLength: 0)
            HStack(spacing: 6) {
                Button("+30") { store.changeRest(30) }.buttonStyle(Key())
                Button("Skip") { store.changeRest(nil) }.buttonStyle(Key(main: true))
            }
        }
    }
}

struct Heart: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        if store.recording {
            HStack(spacing: 8) {
                Label(store.heart.map(String.init) ?? "–", systemImage: "heart.fill").foregroundStyle(.red)
                Text("\(store.calories) cal").foregroundStyle(.secondary)
            }
            .font(.footnote)
            .monospacedDigit()
        }
    }
}

struct AllDone: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "checkmark.circle.fill").font(.largeTitle).foregroundStyle(Look.tint)
            Text("All sets done").font(.headline)
            Text("Finish on your iPhone to save it.").font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
            if store.recording { Button("Stop heart rate") { Task { await store.finish() } }.buttonStyle(Key()) }
        }
    }
}

struct Exercises: View {
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        List(store.board.workout?.items ?? []) { item in
            let done = store.board.count(item)
            Button {
                store.pick(item.key)
                dismiss()
            } label: {
                HStack {
                    Text(item.name).lineLimit(2)
                    Spacer()
                    Text("\(done)/\(item.sets)").foregroundStyle(done >= item.sets ? Look.tint : .secondary).monospacedDigit()
                }
            }
            .disabled(done >= item.sets)
        }
    }
}
