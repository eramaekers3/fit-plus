import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

struct WorkoutWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkoutAttributes.self) { context in
            WorkoutCard(state: context.state, over: context.isStale)
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .foregroundStyle(.white)
                .activityBackgroundTint(Look.background)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let s = context.state
            let resting = s.isResting(over: context.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) { WorkoutCard(state: s, over: context.isStale).padding(.horizontal, 4) }
            } compactLeading: {
                Image(systemName: resting ? "timer" : "dumbbell.fill").foregroundStyle(Look.tint)
            } compactTrailing: {
                if resting, let a = s.restStart, let b = s.restEnds {
                    Text(timerInterval: a...b, countsDown: true).monospacedDigit().multilineTextAlignment(.trailing).frame(maxWidth: 46)
                } else { Text("\(s.done)/\(s.total)").monospacedDigit() }
            } minimal: {
                Image(systemName: resting ? "timer" : "dumbbell.fill").foregroundStyle(Look.tint)
            }
        }
    }
}
