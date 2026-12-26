import SwiftUI

enum Look {
    static let tint = Color(red: 1, green: 0.81, blue: 0.36)
    static let onTint = Color(red: 0.11, green: 0.08, blue: 0.03)
    static let key = Color(white: 0.17)
    static let done = Color(red: 0.56, green: 0.86, blue: 0.62)
}

struct Key: ButtonStyle {
    var main = false
    var height: CGFloat = 42
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.body, design: .rounded).weight(.semibold))
            .lineLimit(1)
            .frame(maxWidth: .infinity, minHeight: height)
            .foregroundStyle(main ? Look.onTint : .white)
            .background(main ? Look.tint : Look.key, in: Capsule())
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
                    else { Pages() }
                }
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { NavigationLink { Exercises() } label: { Image(systemName: "list.bullet") }.accessibilityLabel("Exercises") }
                }
            }
        }
    }
}

/// Every exercise in the workout, side by side. Swipe to move; the one you land on is the one you log.
struct Pages: View {
    @EnvironmentObject private var store: Store
    @State private var page: String?

    var body: some View {
        let items = store.board.workout?.items ?? []
        let now = store.board.current?.key ?? ""
        TabView(selection: Binding(get: { page ?? now }, set: { go(to: $0) })) {
            ForEach(items) { item in
                Group {
                    if item.key == now { SetView(item: item) } else { Peek(item: item) }
                }
                .tag(item.key)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .overlay(alignment: .top) { Dots(items: items, at: page ?? now).offset(y: -5) }
        // After a set, or a set on the phone: follow along to what's next.
        .onChange(of: now) { _, next in withAnimation { page = next } }
    }

    private func go(to key: String) {
        page = key
        if let item = store.board.workout?.items.first(where: { $0.key == key }), store.board.left(item) { store.pick(key) }
    }
}

/// One mark per exercise: filled as it gets done, wide where you are.
struct Dots: View {
    @EnvironmentObject private var store: Store
    let items: [Workout.Item]
    let at: String
    var body: some View {
        HStack(spacing: 3) {
            ForEach(items) { item in
                Capsule().fill(item.key == at ? Look.tint : store.board.left(item) ? Color(white: 0.32) : Look.done).frame(width: item.key == at ? 14 : 5, height: 5)
            }
        }
        .accessibilityHidden(true)
    }
}

/// One you're passing by, or already finished.
struct Peek: View {
    @EnvironmentObject private var store: Store
    let item: Workout.Item
    var body: some View {
        let sets = store.board.sets(item), over = !store.board.left(item)
        VStack(spacing: 5) {
            Title(text: item.name)
            if over { Label("Done", systemImage: "checkmark.circle.fill").font(.system(.footnote, design: .rounded).weight(.semibold)).foregroundStyle(Look.done) }
            else { Text(Board.plan(item)).font(.system(.footnote, design: .rounded)).foregroundStyle(.secondary) }
            ForEach(Array(sets.suffix(4).enumerated()), id: \.offset) { _, s in
                Text(item.jump ? "\(s.reps ?? item.reps) jumps" : "\(Board.weight(s.w ?? item.w, bw: item.bw)) × \(s.reps ?? item.reps)")
                    .font(.system(.body, design: .rounded).weight(.medium)).monospacedDigit()
            }
            Spacer(minLength: 0)
        }
        .padding(.top, 6)
    }
}

struct Title: View {
    let text: String
    var body: some View { Text(text).font(.system(.headline, design: .rounded)).lineLimit(1).minimumScaleFactor(0.65) }
}

struct SetView: View {
    @EnvironmentObject private var store: Store
    let item: Workout.Item
    private enum Field { case weight, reps }
    @FocusState private var field: Field?
    @State private var asking = false
    @State private var turn = 0.0

    var body: some View {
        let board = store.board
        VStack(spacing: 5) {
            Title(text: item.name)
            HStack(spacing: 6) {
                Text(board.setLabel).foregroundStyle(.secondary)
                if store.recording { Heart() }
            }
            .font(.system(.footnote, design: .rounded))
            HStack(spacing: 5) {
                if !item.jump {
                    // Tap one, then turn the Digital Crown.
                    value(Board.weight(board.nextWeight, bw: item.bw).replacingOccurrences(of: " lb", with: ""), .weight, "Weight", unit: "lb")
                }
                value("\(board.nextReps)", .reps, item.unit == "m" ? "Meters" : "Reps", unit: item.unit == "m" ? "m" : item.jump ? "jumps" : "reps")
            }
            .frame(maxHeight: .infinity)
            HStack(spacing: 6) {
                if !store.recording {
                    Button { Task { await store.record() } } label: { Image(systemName: "heart") }.buttonStyle(Key()).frame(width: 46).accessibilityLabel("Start heart rate")
                }
                Button(item.jump ? "Log set" : "Done") { if item.jump { store.log(rir: nil) } else { asking = true } }
                    .buttonStyle(Key(main: true))
                    .disabled(!board.canLog)
                    .opacity(board.canLog ? 1 : 0.4)
            }
        }
        .padding(.top, 6)
        .padding(.bottom, 10)
        .ignoresSafeArea(.container, edges: .bottom)
        .sheet(isPresented: $asking) {
            RepsLeft(aim: item.rir) { rir in asking = false; store.log(rir: rir) }
        }
    }

    private func value(_ text: String, _ which: Field, _ name: String, unit: String) -> some View {
        VStack(spacing: -2) {
            Text(text).font(.system(size: 38, weight: .bold, design: .rounded)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.5).foregroundStyle(Look.tint)
            Text(unit).font(.system(.caption2, design: .rounded)).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 4)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Look.tint.opacity(field == which ? 0.26 : 0.12), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Look.tint.opacity(field == which ? 0.8 : 0), lineWidth: 2))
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
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name) \(text)")
    }
}

/// Reps left in the tank: a tap logs the set.
struct RepsLeft: View {
    let aim: Int?
    let pick: (Int) -> Void
    var body: some View {
        VStack(spacing: 6) {
            Title(text: "Reps left?")
            HStack(spacing: 6) { ForEach(0..<3) { chip($0) } }
            HStack(spacing: 6) { ForEach(3..<5) { chip($0) } }
        }
    }
    private func chip(_ r: Int) -> some View {
        Button(r == 4 ? "4+" : "\(r)") { pick(r) }
            .buttonStyle(Key(main: aim.map { r == $0 || (($0 == 1 || $0 == 2) && r == $0 + 1) } ?? false, height: 50))
            .accessibilityLabel(r == 4 ? "4 or more left" : "\(r) left")
    }
}

/// The countdown, and what's after it. The arrows change what's next while you rest.
struct RestView: View {
    @EnvironmentObject private var store: Store
    let rest: Rest
    var body: some View {
        VStack(spacing: 5) {
            Text(timerInterval: rest.start...rest.ends, countsDown: true)
                .font(.system(size: 46, weight: .bold, design: .rounded))
                .monospacedDigit()
                .multilineTextAlignment(.center)
                .foregroundStyle(Look.tint)
                .frame(maxHeight: .infinity)
            ProgressView(timerInterval: rest.start...rest.ends, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() }).tint(Look.tint)
            HStack(spacing: 2) {
                arrow(-1)
                VStack(spacing: 0) {
                    if let next = store.board.current {
                        Text(next.name).font(.system(.footnote, design: .rounded).weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                        Text("\(store.board.target) · \(store.board.setLabel.lowercased())").font(.system(.caption2, design: .rounded)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
                    } else { Text("Last set done").font(.footnote).foregroundStyle(.secondary) }
                }
                .frame(maxWidth: .infinity)
                arrow(1)
            }
            HStack(spacing: 6) {
                Button("+30") { store.changeRest(30) }.buttonStyle(Key(height: 38))
                Button("Skip") { store.changeRest(nil) }.buttonStyle(Key(main: true, height: 38))
            }
        }
    }
    @ViewBuilder private func arrow(_ by: Int) -> some View {
        let to = store.board.neighbor(by)
        Button { if let to { store.pick(to.key) } } label: { Image(systemName: by < 0 ? "chevron.left" : "chevron.right").font(.body.weight(.bold)).frame(width: 34, height: 36).contentShape(Rectangle()) }
            .buttonStyle(.plain)
            .foregroundStyle(Look.tint)
            .opacity(to == nil ? 0.2 : 1)
            .disabled(to == nil)
            .accessibilityLabel(by < 0 ? "Previous exercise" : "Next exercise")
    }
}

struct Heart: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        HStack(spacing: 3) {
            Image(systemName: "heart.fill").imageScale(.small)
            Text(store.heart.map(String.init) ?? "–").monospacedDigit()
        }
        .foregroundStyle(Color(red: 1, green: 0.45, blue: 0.42))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Heart rate \(store.heart.map(String.init) ?? "unknown")")
    }
}

struct AllDone: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "checkmark.circle.fill").font(.largeTitle).foregroundStyle(Look.done)
            Text("All sets done").font(.headline)
            Text("\(store.board.setsTotal) sets\(store.calories > 0 ? ", \(store.calories) cal" : ""). Finish on your iPhone to save it.").font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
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
                    Text(item.name).font(.system(.body, design: .rounded)).lineLimit(2).foregroundStyle(item.key == store.board.current?.key ? Look.tint : .white)
                    Spacer()
                    if done >= item.sets { Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(Look.done).accessibilityLabel("Done") }
                    else { Text("\(done)/\(item.sets)").foregroundStyle(.secondary).monospacedDigit() }
                }
            }
            .disabled(done >= item.sets)
        }
    }
}
