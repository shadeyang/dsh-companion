import Foundation
import EventKit

// List metadata stays on this Mac. Never fetch a user's other reminders.
struct Target: Codable, Equatable {
    let id: String
    let sourceID: String
    let account: String
    let name: String
    let local: Bool

    init?(_ list: EKCalendar) {
        guard let source = list.source, list.allowsContentModifications,
              !list.isSubscribed, !list.title.isEmpty else { return nil }
        id = list.calendarIdentifier
        sourceID = source.sourceIdentifier
        local = source.sourceType == .local && list.type == .local
        account = source.title.isEmpty ? (local ? "我的 Mac" : "同步账户") : source.title
        name = list.title
    }
}

struct Request: Decodable {
    let op: String
    let target: Target?
    let text: String?
    let at: Double?
    let zone: String?
}
struct Response: Encodable {
    let status: String
    let lists: [Target]?
}
func finish(_ status: String, lists: [Target]? = nil) -> Never {
    let response = Response(status: status, lists: lists)
    FileHandle.standardOutput.write(try! JSONEncoder().encode(response))
    exit(0)
}
@main
struct ReminderHelper {
    static func main() {
        guard let request = try? JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile()),
              ["authorize", "save"].contains(request.op) else { finish("invalid") }

        let store = EKEventStore()
        func authorized() -> Bool {
            let status = EKEventStore.authorizationStatus(for: .reminder)
            if #available(macOS 14, *) { return status == .fullAccess }
            return status == .authorized
        }
        func proceed() {
            guard authorized() else { finish("denied") }
            let lists = store.calendars(for: .reminder)
            if request.op == "authorize" {
                let targets = lists.compactMap(Target.init)
                guard !targets.isEmpty else { finish("missing") }
                finish("ready", lists: targets)
            }
            // Re-check account, name, ID and write access. Never silently redirect a save.
            guard let target = request.target, let list = lists.first(where: { Target($0) == target })
            else { finish("missing") }
            guard let text = request.text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  text.utf16.count <= 256, let at = request.at, let zone = request.zone,
                  let schedule = ReminderSchedule(at: at, zone: zone) else { finish("invalid") }
            let reminder = EKReminder(eventStore: store)
            reminder.calendar = list
            reminder.title = text
            reminder.startDateComponents = schedule.parts
            reminder.dueDateComponents = schedule.parts
            reminder.addAlarm(schedule.alarm)
            do { try store.save(reminder, commit: true) } catch { finish("failed") }
            let id = reminder.calendarItemIdentifier
            // Retry only the lookup, never the write.
            for delay in [0.0, 0.2, 0.6] {
                if delay > 0 { Thread.sleep(forTimeInterval: delay) }
                store.reset()
                guard let result = store.calendarItem(withIdentifier: id) as? EKReminder,
                      result.calendar?.calendarIdentifier == target.id, result.title == text,
                      schedule.matches(due: result.dueDateComponents, start: result.startDateComponents,
                                       alarms: result.alarms) else { continue }
                finish("saved")
            }
            finish("unknown")
        }
        if request.op == "authorize" && EKEventStore.authorizationStatus(for: .reminder) == .notDetermined {
            let callback: EKEventStoreRequestAccessCompletionHandler = { granted, _ in
                guard granted else { finish("denied") }
                DispatchQueue.main.async { proceed() }
            }
            if #available(macOS 14, *) { store.requestFullAccessToReminders(completion: callback) }
            else { store.requestAccess(to: .reminder, completion: callback) }
            dispatchMain()
        }
        proceed()
    }
}
