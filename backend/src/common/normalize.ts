/** Exact-match key for an email: trimmed and lower-cased. No provider-specific rewriting. */
export function normalizeEmail(value: string | null | undefined): string | null {
  const email = (value ?? '').trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

/**
 * E.164-style match key. A bare 10-digit number (or one with a leading trunk 0)
 * gets the workspace's default country code.
 */
export function normalizePhone(value: string | null | undefined, defaultCountryCode = '+91'): string | null {
  const raw = (value ?? '').trim()
  if (!raw || /[a-z]/i.test(raw)) return null
  let digits = raw.replace(/\D/g, '')
  const international = raw.startsWith('+') || digits.startsWith('00')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (!international) {
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
    if (digits.length === 10) digits = defaultCountryCode.replace(/\D/g, '') + digits
  }
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
}

export function normalizeText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export const SEARCH_PREFIX_MAX = 40

/** Every prefix of the full contact name and full company name (core search semantics). */
export function searchPrefixes(...values: (string | null | undefined)[]): string[] {
  const out = new Set<string>()
  for (const value of values) {
    const text = normalizeText(value)
    for (let i = 1; i <= Math.min(text.length, SEARCH_PREFIX_MAX); i++) out.add(text.slice(0, i).trimEnd())
  }
  return [...out].filter(Boolean)
}

const COMPANY_SUFFIX = /\b(private|pvt|limited|ltd|llp|llc|inc|incorporated|corp|corporation|company|co|gmbh|plc)\b/g

export function normalizeCompany(value: string | null | undefined): string {
  return normalizeText(value).replace(/[^a-z0-9 ]/g, ' ').replace(COMPANY_SUFFIX, ' ').replace(/\s+/g, ' ').trim()
}

/** Prevents spreadsheet formula injection while keeping phone numbers intact. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  const looksNumeric = /^[+-]?[\d\s().-]*$/.test(text)
  if (!looksNumeric && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const csvRow = (cells: unknown[]) => cells.map(csvCell).join(',')
