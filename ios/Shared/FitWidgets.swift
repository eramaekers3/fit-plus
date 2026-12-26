import SwiftUI
import WidgetKit

/// What fit+ last said about your week (src/lib/widget.js).
struct FitSnap: Codable {
    struct Lift: Codable { var title: String; var short: String; var mins: String; var items: [Item] }
    struct Item: Codable { var name: String; var plan: String }
    struct Day: Codable { var date: String; var done: [String]; var plan: [Plan] }
    struct Plan: Codable { var type: String; var label: String; var start: Int? }
    var accent: String?
    /// The next lift this week. None once they're all done.
    var next: Lift?
    var live: Bool
    var done: Int
    var total: Int
    var days: [Day]

    static let sample = FitSnap(accent: nil, next: Lift(title: "Day 2", short: "Upper + legs", mins: "52 min", items: [
        Item(name: "Broad jump", plan: "3 × 3"), Item(name: "Bench press", plan: "4 × 5 · 185"), Item(name: "Hip thrust", plan: "3 × 10 · 205"), Item(name: "One-arm DB row", plan: "3 × 12 · 65"), Item(name: "Leg press", plan: "3 × 12 · 270"),
    ]), live: false, done: 1, total: 3, days: (0..<7).map { i in
        let cal = Calendar.current, now = Date(), back = (cal.component(.weekday, from: now) + 5) % 7
        let d = cal.date(byAdding: .day, value: i - back, to: now) ?? now
        return Day(date: Snap.day(d), done: i < back && i % 2 == 0 ? ["lift"] : [], plan: i == back ? [Plan(type: "lift", label: "Day 2", start: 1050)] : i > back && i % 2 == 0 ? [Plan(type: "lift", label: "Day 3", start: 1050)] : [])
    })
}

struct FitEntry: TimelineEntry {
    var date: Date
    var snap: FitSnap?
    var tint: Color { Color(hex: snap?.accent, or: Look.tint) }
    /// The week it knows about is over.
    var stale: Bool { (snap?.days.last?.date ?? "") < Snap.day(date) }

    /// "Today 5:30pm", "Mon 5:30pm"
    var when: String? {
        let today = Snap.day(date)
        for day in snap?.days ?? [] where day.date >= today {
            guard let lift = day.plan.first(where: { $0.type == "lift" }), let d = Snap.date(day.date) else { continue }
            let name = day.date == today ? "Today" : d.formatted(.dateTime.weekday(.abbreviated))
            return lift.start.map { "\(name) \(Snap.clock($0))" } ?? name
        }
        return nil
    }
    /// What's on today besides lifting.
    var other: String? { snap?.days.first { $0.date == Snap.day(date) }?.plan.first { $0.type != "lift" && $0.type != "rest" }?.label }

    var headline: String {
        guard let snap else { return "Open fit+" }
        if stale { return "New week" }
        return snap.next?.short ?? "All lifts done"
    }
    var detail: String {
        guard let snap else { return "to fill this in" }
        if stale { return "Open fit+ to plan it" }
        if snap.live { return "In progress" }
        guard let next = snap.next else { return other ?? "\(snap.done) this week" }
        return [when, next.mins].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

struct FitProvider: TimelineProvider {
    func placeholder(in context: Context) -> FitEntry { FitEntry(date: .now, snap: .sample) }
    func getSnapshot(in context: Context, completion: @escaping (FitEntry) -> Void) { completion(FitEntry(date: .now, snap: Snap.read(FitSnap.self) ?? (context.isPreview ? .sample : nil))) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<FitEntry>) -> Void) {
        // The app refreshes this when something changes. On its own, only the day turns over.
        let snap = Snap.read(FitSnap.self), today = Calendar.current.startOfDay(for: .now)
        let days = (1...7).compactMap { Calendar.current.date(byAdding: .day, value: $0, to: today) }
        completion(Timeline(entries: ([Date()] + days).map { FitEntry(date: $0, snap: snap) }, policy: .atEnd))
    }
}

struct NextWorkout: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "fit.next", provider: FitProvider()) { FitWidgetView(entry: $0) }
            .configurationDisplayName("Next workout")
            .description("What you’re lifting next, when, and how your week is going.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

struct FitWidgetView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var mode
    let entry: FitEntry
    var body: some View {
        FitFace(entry: entry, family: family, flat: mode != .fullColor)
            .widgetURL(URL(string: "plus://open/#train"))
            .containerBackground(for: .widget) { if family == .systemSmall || family == .systemMedium { Look.background } }
    }
}

struct FitFace: View {
    let entry: FitEntry
    let family: WidgetFamily
    var flat = false

    var body: some View {
        switch family {
        case .accessoryInline: Text(entry.snap?.next == nil || entry.stale ? entry.headline : "\(entry.headline) · \(entry.when ?? "this week")")
        case .accessoryCircular:
            let s = entry.stale ? nil : entry.snap
            Gauge(value: Double(s?.done ?? 0), in: 0...Double(max(1, s?.total ?? 3))) { Image(systemName: "dumbbell.fill") } currentValueLabel: { Text("\(s?.done ?? 0)/\(s?.total ?? 3)").fontDesign(.rounded) }
                .gaugeStyle(.accessoryCircularCapacity).widgetAccentable()
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Label(entry.headline, systemImage: "dumbbell.fill").font(.system(.headline, design: .rounded)).lineLimit(1).minimumScaleFactor(0.8).widgetAccentable()
                Text(entry.detail).font(.system(.subheadline, design: .rounded)).lineLimit(1).minimumScaleFactor(0.8)
                if let s = entry.snap, !entry.stale { Text("\(s.done) of \(s.total) lifts this week").font(.system(.footnote, design: .rounded)).foregroundStyle(.secondary).lineLimit(1) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .systemMedium:
            HStack(spacing: 16) {
                main.frame(maxWidth: .infinity)
                if let items = entry.snap?.next?.items, !entry.stale {
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(Array(items.prefix(5).enumerated()), id: \.offset) { _, item in
                            HStack(spacing: 6) {
                                Text(item.name).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                                Text(item.plan).foregroundStyle(.white.opacity(0.62)).monospacedDigit().lineLimit(1).layoutPriority(1)
                            }
                        }
                        if items.count > 5 { Text("\(items.count - 5) more").foregroundStyle(.white.opacity(0.62)) }
                    }
                    .font(.system(size: 12.5, weight: .medium, design: .rounded))
                    .frame(maxWidth: .infinity)
                }
            }
            .foregroundStyle(.white)
        default: main.foregroundStyle(.white)
        }
    }

    private var main: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Image(systemName: "dumbbell.fill").font(.system(size: 15, weight: .semibold)).foregroundStyle(entry.tint).widgetAccentable()
                Spacer()
                if let s = entry.snap, !entry.stale { Text("\(s.done)/\(s.total)").font(.system(size: 14, weight: .bold, design: .rounded)).monospacedDigit().foregroundStyle(.white.opacity(0.7)) }
            }
            Spacer(minLength: 2)
            Text(entry.headline).font(.system(size: 21, weight: .bold, design: .rounded)).lineLimit(2).minimumScaleFactor(0.75).fixedSize(horizontal: false, vertical: true)
            Text(entry.detail).font(.system(size: 13, weight: .medium, design: .rounded)).foregroundStyle(.white.opacity(0.7)).lineLimit(1).minimumScaleFactor(0.75)
            Spacer(minLength: 4)
            week
        }
    }

    /// Monday to Sunday: filled when you lifted, a ring where a lift is planned, a dot for cardio.
    private var week: some View {
        HStack(spacing: 0) {
            let today = Snap.day(entry.date)
            ForEach(Array((entry.snap?.days ?? []).enumerated()), id: \.offset) { i, day in
                let lifted = day.done.contains("lift"), planned = day.date >= today && day.plan.contains { $0.type == "lift" }
                VStack(spacing: 4) {
                    ZStack {
                        Circle().fill(lifted ? entry.tint : .white.opacity(planned ? 0 : 0.12))
                        if planned, !lifted { Circle().strokeBorder(entry.tint, lineWidth: 2) }
                        if !lifted, !planned, !day.done.isEmpty { Circle().fill(entry.tint).frame(width: 5, height: 5) }
                    }
                    .frame(width: 13, height: 13)
                    .widgetAccentable(lifted || planned)
                    Text(["M", "T", "W", "T", "F", "S", "S"][i % 7]).font(.system(size: 10, weight: day.date == today ? .heavy : .medium, design: .rounded)).foregroundStyle(.white.opacity(day.date == today ? 1 : 0.55))
                }
                .frame(maxWidth: .infinity)
            }
        }
        .opacity(entry.stale ? 0 : 1)
    }
}
