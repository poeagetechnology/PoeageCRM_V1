import { Timestamp } from 'firebase-admin/firestore'

/** Firestore Timestamps leave the API as ISO-8601 strings. */
export function serialize<T = any>(value: unknown): T {
  if (value instanceof Timestamp) return value.toDate().toISOString() as T
  if (value instanceof Date) return value.toISOString() as T
  if (Array.isArray(value)) return value.map((v) => serialize(v)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, serialize(v)])) as T
  }
  return value as T
}

export const ts = (date: Date) => Timestamp.fromDate(date)

export function toDate(value: unknown): Date | null {
  if (!value) return null
  if (value instanceof Timestamp) return value.toDate()
  if (value instanceof Date) return value
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? null : date
}

export function parseDate(value: string, field: string, errorFactory: (message: string) => Error): Date {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw errorFactory(`${field} must be a valid ISO-8601 date.`)
  return date
}
