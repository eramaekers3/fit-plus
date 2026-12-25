import Foundation

// Checks the workout logic the Lock Screen and the watch share. Run by .github/workflows/ios.yml.
var failed = 0
func check(_ ok: Bool, _ what: String) { if !ok { failed += 1; print("::error::\(what)") } }
func item(_ key: String, sets: Int, ss: String? = nil, w: Double? = 100, bw: Bool = false, log: [String] = []) -> Workout.Item {
    Workout.Item(key: key, name: key, kind: "acc", sets: sets, reps: 8, w: w, bw: bw, step: 5, rest: 90, ss: ss, rir: 2, unit: "reps", log: log.map { Workout.Done(id: $0) })
}

var b = Board()
b.take(Workout(id: "s", title: "Lower", items: [item("a", sets: 2), item("b", sets: 2, ss: "A"), item("c", sets: 2, ss: "A"), item("d", sets: 1, w: nil), item("e", sets: 1, w: nil, bw: true)]))
var order: [String] = []
while let now = b.current?.key {
    if !b.canLog { b.weight = 45 }
    order.append(now)
    check(b.log(rir: 2) != nil, "couldn't log \(now)")
}
check(order == ["a", "a", "b", "c", "b", "c", "d", "e"], "order \(order)")
check(b.setsDone == 8 && b.setsTotal == 8, "count \(b.setsDone)/\(b.setsTotal)")
check(b.log(rir: 1) == nil, "logged past the end")
check(b.mine.last?.w == 0, "bodyweight set should be 0 lb")

// The other device gets the same sets once, whichever way they arrive.
var other = Board()
other.take(b.workout)
let first = b.mine[0]
check(other.add(first) && !other.add(first), "a set counted twice")
check(other.rest?.total == 90, "no rest after a set")
other.take(b.merged)
check(other.mine.isEmpty && other.setsDone == 8, "merged \(other.setsDone)")
// Removed on the phone after it was taken in: it doesn't come back.
b.take(b.workout, got: b.mine.map(\.id))
check(b.mine.isEmpty && b.setsDone == 0, "a removed set came back")
b.take(nil)
check(b.current == nil && b.workout == nil, "still open")

// What the page sends decodes.
let page = CommandLine.arguments.count > 1 ? try JSONDecoder().decode(Workout.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) : nil
check(page.map { $0.items.count == 3 && $0.items[0].log.count == 1 } ?? false, "page's workout: \(String(describing: page))")
print(failed == 0 ? "Workout logic: all good" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
