import Foundation
import EventKit

struct ReminderSchedule {
    let date: Date
    let calendar: Calendar
    var parts: DateComponents {
        calendar.dateComponents([.calendar,.year,.month,.day,.hour,.minute,.second,.timeZone], from: date)
    }
    var alarm: EKAlarm { EKAlarm(absoluteDate: date) }

    init?(at: Double, zone: String) {
        guard at.truncatingRemainder(dividingBy: 60000) == 0,
              let tz = TimeZone(identifier: zone) else { return nil }
        let when = Date(timeIntervalSince1970: at / 1000)
        guard when > Date(), when < Date.distantFuture,
              tz.secondsFromGMT(for: when) == TimeZone.current.secondsFromGMT(for: when)
        else { return nil }
        date = when
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = .current
        calendar = gregorian
    }

    func matches(due: DateComponents?, start: DateComponents?, alarms: [EKAlarm]?) -> Bool {
        guard let due, due.hour != nil, due.minute != nil, calendar.date(from: due) == date,
              let alarms, alarms.count == 1, let alarm = alarms.first, alarm.structuredLocation == nil
        else { return false }
        if let absolute = alarm.absoluteDate { return absolute == date }
        // Some providers normalize absolute alarms to a zero offset from the start.
        guard alarm.relativeOffset == 0, let start else { return false }
        return calendar.date(from: start) == date
    }
}
