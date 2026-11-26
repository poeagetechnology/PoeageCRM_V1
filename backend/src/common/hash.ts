import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** Stable document ID from its parts. Parts are length-prefixed so they cannot collide by concatenation. */
export const stableId = (...parts: (string | number)[]) =>
  sha256(parts.map((p) => `${String(p).length}:${p}`).join('|')).slice(0, 40)

export const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('hex')

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export const newSecret = () => randomBytes(32).toString('base64url')

/** JSON with sorted keys, so semantically equal payloads hash identically. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
}
