import Foundation
import EventKit

// Use real EventKit alarms without opening a store or prompting for user data.
@main
struct ScheduleTest {
    static func main() {
        let at = (Date().timeIntervalSince1970 / 60).rounded(.up) * 60000 + 120000
        let zone = TimeZone.current.identifier
        let schedule = ReminderSchedule(at: at, zone: zone)!
        let parts = schedule.parts
        precondition(parts.calendar?.identifier == .gregorian && parts.timeZone == .current)
        precondition(parts.second == 0 && schedule.alarm.absoluteDate == Date(timeIntervalSince1970: at / 1000))
        precondition(schedule.matches(due: parts, start: parts, alarms: [schedule.alarm]))
        precondition(schedule.matches(due: parts, start: parts, alarms: [EKAlarm(relativeOffset: 0)]))
        precondition(!schedule.matches(due: parts, start: parts, alarms: [EKAlarm(relativeOffset: -60)]))
        precondition(!schedule.matches(due: parts, start: parts, alarms: [schedule.alarm, schedule.alarm]))
        precondition(!schedule.matches(due: nil, start: parts, alarms: [schedule.alarm]))
        precondition(!schedule.matches(due: parts, start: parts, alarms: nil))
        precondition(ReminderSchedule(at: 0, zone: zone) == nil)
        precondition(ReminderSchedule(at: at + 999, zone: zone) == nil)
        precondition(ReminderSchedule(at: at, zone: "bad zone") == nil)
        print("PASS native EventKit due date, alarm and readback validation")
    }
}
