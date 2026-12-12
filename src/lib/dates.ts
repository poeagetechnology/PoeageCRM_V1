// Calendar dates are stored as YYYY-MM-DD in the user's own time zone.
// toISOString() is UTC, which in India reports yesterday until 05:30.

const pad = (n: number) => String(n).padStart(2, '0')

export const localDate = (date: Date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const localMonth = (date: Date = new Date()) => localDate(date).slice(0, 7)

export const localTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`

/** Reads a YYYY-MM-DD value as local midnight (new Date('2026-01-01') would be UTC). */
export const parseDate = (value: string) =>
  new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)

export const addDays = (date: Date, days: number) => {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}
