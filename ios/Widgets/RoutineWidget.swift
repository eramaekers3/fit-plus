import ActivityKit
import SwiftUI
import WidgetKit

/// A stretch or warm-up, on the Lock Screen and in the Dynamic Island.
struct RoutineWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RoutineAttributes.self) { context in
            let theme = context.state.theme ?? Theme.saved
            RoutineCard(kind: context.attributes.kind, state: context.state, over: context.isStale)
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .themed(theme)
                .liveBackground(theme)
        } dynamicIsland: { context in
            let s = context.state
            let theme = s.theme ?? Theme.saved
            let paint = Paint(theme, dark: true)
            let icon = s.finished ? "checkmark" : s.pausedLeft != nil ? "pause.fill" : context.attributes.kind == "warm" ? "flame.fill" : "figure.flexibility"
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) { RoutineCard(kind: context.attributes.kind, state: s, over: context.isStale).padding(.horizontal, 4).themed(theme, .dark) }
            } compactLeading: {
                Image(systemName: icon).foregroundStyle(paint.tint)
            } compactTrailing: {
                if s.finished { Text("Done").font(paint.body(15, strong: true)) }
                else { RoutineClock(from: s.start, to: context.isStale ? s.allEnds : s.ends, left: s.pausedLeft, size: 15).themed(theme, .dark) }
            } minimal: {
                Image(systemName: icon).foregroundStyle(paint.tint)
            }
            .keylineTint(paint.tint)
        }
    }
}
