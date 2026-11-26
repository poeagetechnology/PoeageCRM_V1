const SENSITIVE_KEY = /(authorization|token|secret|password|api[-_]?key|cookie|email|phone|signature|body|transcript|notes|content)/i
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const BEARER = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi
const API_KEY = /sk-[A-Za-z0-9_-]{8,}/g
const LONG_DIGITS = /\+?\d[\d\s-]{7,}\d/g

export function redactText(value: string): string {
  return value
    .replace(BEARER, 'Bearer [redacted]')
    .replace(API_KEY, '[redacted-key]')
    .replace(EMAIL, '[redacted-email]')
    .replace(LONG_DIGITS, '[redacted-number]')
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]'
  if (typeof value === 'string') return redactText(value)
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) =>
      [k, SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1)]))
  }
  return value
}

type Level = 'info' | 'warn' | 'error'

export function log(level: Level, message: string, fields: Record<string, unknown> = {}) {
  if (process.env.LOG_LEVEL === 'silent') return
  const line = JSON.stringify({ time: new Date().toISOString(), level, message: redactText(message), ...(redact(fields) as object) })
  if (level === 'error') process.stderr.write(line + '\n')
  else process.stdout.write(line + '\n')
}

export function describeError(error: unknown): string {
  return redactText(error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 500)
}
