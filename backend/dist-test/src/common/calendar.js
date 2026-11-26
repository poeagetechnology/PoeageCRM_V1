"use strict";
// Business-hours arithmetic in the workspace time zone, using only Intl.
Object.defineProperty(exports, "__esModule", { value: true });
exports.localDay = exports.dayKey = void 0;
exports.isValidTimezone = isValidTimezone;
exports.wallTime = wallTime;
exports.zonedToUtc = zonedToUtc;
exports.dayBounds = dayBounds;
exports.validateCalendar = validateCalendar;
exports.addBusinessMinutes = addBusinessMinutes;
exports.businessMinutesBetween = businessMinutesBetween;
const formatters = new Map();
function formatter(timezone) {
    let f = formatters.get(timezone);
    if (!f) {
        f = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone, hourCycle: 'h23',
            year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
        });
        formatters.set(timezone, f);
    }
    return f;
}
function isValidTimezone(timezone) {
    try {
        formatter(timezone);
        return true;
    }
    catch {
        return false;
    }
}
function wallTime(date, timezone) {
    const parts = Object.fromEntries(formatter(timezone).formatToParts(date).map((p) => [p.type, p.value]));
    return {
        year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
        hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
    };
}
function offsetMs(date, timezone) {
    const w = wallTime(date, timezone);
    return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(date.getTime() / 1000) * 1000;
}
/** UTC instant for a wall-clock time in a zone. The second pass handles DST boundaries. */
function zonedToUtc(year, month, day, hour, minute, timezone) {
    const guess = Date.UTC(year, month - 1, day, hour, minute);
    let utc = guess - offsetMs(new Date(guess), timezone);
    utc = guess - offsetMs(new Date(utc), timezone);
    return new Date(utc);
}
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (w) => `${w.year}-${pad(w.month)}-${pad(w.day)}`;
exports.dayKey = dayKey;
const localDay = (date, timezone) => (0, exports.dayKey)(wallTime(date, timezone));
exports.localDay = localDay;
/** [start, end) of the workspace-local day containing `date`. */
function dayBounds(date, timezone) {
    const w = wallTime(date, timezone);
    const next = new Date(Date.UTC(w.year, w.month - 1, w.day + 1));
    return {
        start: zonedToUtc(w.year, w.month, w.day, 0, 0, timezone),
        end: zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timezone),
    };
}
const parseClock = (value) => {
    const [h, m] = value.split(':').map(Number);
    return [h, m];
};
function validateCalendar(calendar) {
    if (!isValidTimezone(calendar.timezone))
        return 'Unknown time zone.';
    if (!calendar.workdays.length || calendar.workdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
        return 'Choose at least one valid workday.';
    }
    const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!clock.test(calendar.start) || !clock.test(calendar.end) || calendar.start >= calendar.end) {
        return 'Business hours need a start time earlier than the end time (HH:mm).';
    }
    if (calendar.holidays.some((h) => !/^\d{4}-\d{2}-\d{2}$/.test(h)))
        return 'Holidays must use YYYY-MM-DD.';
    return null;
}
function windowFor(year, month, day, calendar) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (!calendar.workdays.includes(weekday) || calendar.holidays.includes((0, exports.dayKey)({ year, month, day })))
        return null;
    const [sh, sm] = parseClock(calendar.start);
    const [eh, em] = parseClock(calendar.end);
    return [zonedToUtc(year, month, day, sh, sm, calendar.timezone), zonedToUtc(year, month, day, eh, em, calendar.timezone)];
}
function* businessWindows(from, calendar, maxDays) {
    const w = wallTime(from, calendar.timezone);
    for (let i = 0; i < maxDays; i++) {
        const d = new Date(Date.UTC(w.year, w.month - 1, w.day + i));
        const window = windowFor(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), calendar);
        if (window)
            yield window;
    }
}
function addBusinessMinutes(from, minutes, calendar) {
    let remaining = minutes * 60_000;
    for (const [open, close] of businessWindows(from, calendar, 3660)) {
        const start = Math.max(open.getTime(), from.getTime());
        if (start >= close.getTime())
            continue;
        const available = close.getTime() - start;
        if (remaining <= available)
            return new Date(start + remaining);
        remaining -= available;
    }
    throw new Error('Business calendar has no reachable working time');
}
function businessMinutesBetween(from, to, calendar) {
    if (to <= from)
        return 0;
    let total = 0;
    for (const [open, close] of businessWindows(from, calendar, 3660)) {
        if (open >= to)
            break;
        total += Math.max(0, Math.min(close.getTime(), to.getTime()) - Math.max(open.getTime(), from.getTime()));
    }
    return Math.round(total / 60_000);
}
//# sourceMappingURL=calendar.js.map