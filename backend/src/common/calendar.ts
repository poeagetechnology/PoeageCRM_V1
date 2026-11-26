// Business-hours arithmetic in the workspace time zone, using only Intl.

export interface BusinessCalendar {
  timezone: string
  /** 0 = Sunday ... 6 = Saturday */
  workdays: number[]
  start: string // HH:mm
  end: string // HH:mm
  holidays: string[] // YYYY-MM-DD in workspace time
}

interface Wall { year: number; month: number; day: number; hour: number; minute: number; second: number }

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timezone: string) {
  let f = formatters.get(timezone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
    formatters.set(timezone, f)
  }
  return f
}

export function isValidTimezone(timezone: string): boolean {
  try {
    formatter(timezone)
    return true
  } catch {
    return false
  }
}

export function wallTime(date: Date, timezone: string): Wall {
  const parts = Object.fromEntries(formatter(timezone).formatToParts(date).map((p) => [p.type, p.value]))
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  }
}

function offsetMs(date: Date, timezone: string) {
  const w = wallTime(date, timezone)
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(date.getTime() / 1000) * 1000
}

/** UTC instant for a wall-clock time in a zone. The second pass handles DST boundaries. */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, timezone: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  let utc = guess - offsetMs(new Date(guess), timezone)
  utc = guess - offsetMs(new Date(utc), timezone)
  return new Date(utc)
}

const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (w: { year: number; month: number; day: number }) => `${w.year}-${pad(w.month)}-${pad(w.day)}`

export const localDay = (date: Date, timezone: string) => dayKey(wallTime(date, timezone))

/** [start, end) of the workspace-local day containing `date`. */
export function dayBounds(date: Date, timezone: string): { start: Date; end: Date } {
  const w = wallTime(date, timezone)
  const next = new Date(Date.UTC(w.year, w.month - 1, w.day + 1))
  return {
    start: zonedToUtc(w.year, w.month, w.day, 0, 0, timezone),
    end: zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timezone),
  }
}

const parseClock = (value: string): [number, number] => {
  const [h, m] = value.split(':').map(Number)
  return [h, m]
}

export function validateCalendar(calendar: BusinessCalendar): string | null {
  if (!isValidTimezone(calendar.timezone)) return 'Unknown time zone.'
  if (!calendar.workdays.length || calendar.workdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    return 'Choose at least one valid workday.'
  }
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/
  if (!clock.test(calendar.start) || !clock.test(calendar.end) || calendar.start >= calendar.end) {
    return 'Business hours need a start time earlier than the end time (HH:mm).'
  }
  if (calendar.holidays.some((h) => !/^\d{4}-\d{2}-\d{2}$/.test(h))) return 'Holidays must use YYYY-MM-DD.'
  return null
}

function windowFor(year: number, month: number, day: number, calendar: BusinessCalendar): [Date, Date] | null {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  if (!calendar.workdays.includes(weekday) || calendar.holidays.includes(dayKey({ year, month, day }))) return null
  const [sh, sm] = parseClock(calendar.start)
  const [eh, em] = parseClock(calendar.end)
  return [zonedToUtc(year, month, day, sh, sm, calendar.timezone), zonedToUtc(year, month, day, eh, em, calendar.timezone)]
}

function* businessWindows(from: Date, calendar: BusinessCalendar, maxDays: number): Generator<[Date, Date]> {
  const w = wallTime(from, calendar.timezone)
  for (let i = 0; i < maxDays; i++) {
    const d = new Date(Date.UTC(w.year, w.month - 1, w.day + i))
    const window = windowFor(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), calendar)
    if (window) yield window
  }
}

export function addBusinessMinutes(from: Date, minutes: number, calendar: BusinessCalendar): Date {
  let remaining = minutes * 60_000
  for (const [open, close] of businessWindows(from, calendar, 3660)) {
    const start = Math.max(open.getTime(), from.getTime())
    if (start >= close.getTime()) continue
    const available = close.getTime() - start
    if (remaining <= available) return new Date(start + remaining)
    remaining -= available
  }
  throw new Error('Business calendar has no reachable working time')
}

export function businessMinutesBetween(from: Date, to: Date, calendar: BusinessCalendar): number {
  if (to <= from) return 0
  let total = 0
  for (const [open, close] of businessWindows(from, calendar, 3660)) {
    if (open >= to) break
    total += Math.max(0, Math.min(close.getTime(), to.getTime()) - Math.max(open.getTime(), from.getTime()))
  }
  return Math.round(total / 60_000)
}
