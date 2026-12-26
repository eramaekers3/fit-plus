import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

struct WorkoutWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkoutAttributes.self) { context in
            let theme = context.state.theme ?? Theme.saved
            WorkoutCard(state: context.state, over: context.isStale)
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .themed(theme)
                .liveBackground(theme)
        } dynamicIsland: { context in
            let s = context.state
            let theme = s.theme ?? Theme.saved
            let paint = Paint(theme, dark: true)
            let resting = s.isResting(over: context.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) { WorkoutCard(state: s, over: context.isStale).padding(.horizontal, 4).themed(theme, .dark) }
            } compactLeading: {
                Image(systemName: resting ? "timer" : "dumbbell.fill").foregroundStyle(paint.tint)
            } compactTrailing: {
                if resting, let a = s.restStart, let b = s.restEnds {
                    Text(timerInterval: a...b, countsDown: true).font(paint.clock(15)).minimumScaleFactor(0.7).multilineTextAlignment(.trailing).frame(maxWidth: 46)
                } else { Text("\(s.done)/\(s.total)").font(paint.body(15, strong: true)).monospacedDigit() }
            } minimal: {
                Image(systemName: resting ? "timer" : "dumbbell.fill").foregroundStyle(paint.tint)
            }
            .keylineTint(paint.tint)
        }
    }
}
