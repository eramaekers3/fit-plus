import HealthKit
import UIKit

enum AppConfig {
    static let id = "fit"
    static let name = "fit+"
    static let url = URL(string: "https://fit-plus-sage.vercel.app/")!
    static let background = UIColor(red: 0.149, green: 0.149, blue: 0.141, alpha: 1)
}

enum Features {
    @MainActor static func install(on web: Web) {
        Workouts.install(on: web)
        WorkoutHub.shared.install(on: web)
        RoutineHub.shared.install(on: web)
        WidgetBridge.install(on: web)
        ThemeBridge.install(on: web) { _ in
            await WorkoutHub.shared.restyle()
            await RoutineHub.shared.restyle()
        }
    }
    @MainActor static func becameActive() {}
}

/// Saves finished workouts to Apple Health, unless your watch already recorded one at the time.
enum Workouts {
    private static let store = HKHealthStore()
    private static let type = HKObjectType.workoutType()

    @MainActor static func install(on web: Web) {
        web.on("workout.state") { _ in
            guard HKHealthStore.isHealthDataAvailable() else { return "unavailable" }
            switch store.authorizationStatus(for: type) {
            case .sharingAuthorized: return "on"
            case .sharingDenied: return "denied"
            default: return "off"
            }
        }
        web.on("workout.connect") { _ in
            try await store.requestAuthorization(toShare: [type], read: [type])
            return store.authorizationStatus(for: type) == .sharingAuthorized ? "on" : "denied"
        }
        web.on("workout.save") { args in
            guard store.authorizationStatus(for: type) == .sharingAuthorized, let id = args["id"] as? String,
                  let a = args["start"] as? Double, let b = args["end"] as? Double, b > a else { return "skipped" }
            // Your watch is saving this one, with your heart rate.
            if UserDefaults.standard.string(forKey: "watch.recorded") == id { return "already" }
            let start = Date(timeIntervalSince1970: a / 1000), end = Date(timeIntervalSince1970: b / 1000)
            let overlap = HKSampleQueryDescriptor(predicates: [.workout(HKQuery.predicateForSamples(withStart: start, end: end))], sortDescriptors: [], limit: 1)
            guard try await overlap.result(for: store).isEmpty else { return "already" }
            let config = HKWorkoutConfiguration()
            config.activityType = .traditionalStrengthTraining
            config.locationType = .indoor
            let builder = HKWorkoutBuilder(healthStore: store, configuration: config, device: .local())
            try await builder.beginCollection(at: start)
            try await builder.addMetadata([HKMetadataKeyExternalUUID: id, HKMetadataKeyWorkoutBrandName: args["title"] as? String ?? "fit+"])
            try await builder.endCollection(at: end)
            _ = try await builder.finishWorkout()
            return "saved"
        }
    }
}
