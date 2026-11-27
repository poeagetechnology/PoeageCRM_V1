// Pure functions: fuzzy company matching, score calibration and attribution.
import type { ScoreComponent } from '../leads/lead.types'
import type { ScoringConfig } from '../settings/settings.types'

export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length]
}

export interface Similarity {
  score: number
  signals: string[]
}

/** Inputs are normalized company keys (legal suffixes already removed). */
export function companySimilarity(a: string, b: string): Similarity {
  if (!a || !b) return { score: 0, signals: [] }
  if (a === b) return { score: 1, signals: ['Same name ignoring legal suffixes and punctuation'] }
  const characters = 1 - editDistance(a, b) / Math.max(a.length, b.length)
  const x = new Set(a.split(' '))
  const y = new Set(b.split(' '))
  const shared = [...x].filter((t) => y.has(t))
  const tokens = shared.length / new Set([...x, ...y]).size
  const compact = a.replace(/ /g, '') === b.replace(/ /g, '')
  const score = compact ? 0.97 : Math.max(characters, tokens * 0.95)
  const signals = [
    ...(compact ? ['Differs only in spacing'] : []),
    ...(shared.length ? [`Shared words: ${shared.join(', ')}`] : []),
    `Spelling similarity ${Math.round(characters * 100)}%`,
  ]
  return { score: Math.round(score * 100) / 100, signals }
}

export const MIN_CALIBRATION_SAMPLE = 20
type Key = ScoreComponent['key']
const KEYS: Key[] = ['fit', 'intent', 'engagement', 'readiness', 'completeness']

/** Largest-remainder rounding, so integer weights always add up to the total. */
export function apportion(values: number[], total: number): number[] {
  const sum = values.reduce((a, b) => a + b, 0)
  if (!sum) return values.map((_, i) => Math.floor(total / values.length) + (i < total % values.length ? 1 : 0))
  const exact = values.map((v) => (v / sum) * total)
  const out = exact.map(Math.floor)
  const order = exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let i = 0; out.reduce((a, b) => a + b, 0) < total; i++) out[order[i % order.length][1]]++
  return out
}

/**
 * Compares how strongly each component was met by converted and lost leads, then
 * moves the current weights halfway toward what separates the two. A proposal only.
 */
export function calibrate(
  outcomes: { converted: boolean; components: ScoreComponent[] }[],
  current: ScoringConfig['weights'],
) {
  const converted = outcomes.filter((o) => o.converted)
  const lost = outcomes.filter((o) => !o.converted)
  const fraction = (list: typeof outcomes, key: Key) => {
    const values = list.map((o) => o.components.find((c) => c.key === key)).filter((c): c is ScoreComponent => Boolean(c && c.weight))
    return values.length ? values.reduce((sum, c) => sum + c.points / c.weight, 0) / values.length : 0
  }
  const signals = KEYS.map((key) => {
    const won = fraction(converted, key)
    const lose = fraction(lost, key)
    return { key, metByConverted: Math.round(won * 100) / 100, metByLost: Math.round(lose * 100) / 100, lift: Math.round((won - lose) * 100) / 100 }
  })
  const enough = converted.length >= MIN_CALIBRATION_SAMPLE && lost.length >= MIN_CALIBRATION_SAMPLE
  let proposed: ScoringConfig['weights'] | null = null
  if (enough) {
    const lift = apportion(signals.map((s) => Math.max(0, s.lift)), 100)
    const blended = apportion(KEYS.map((k, i) => (current[k] + lift[i]) / 2), 100)
    proposed = Object.fromEntries(KEYS.map((k, i) => [k, blended[i]])) as ScoringConfig['weights']
  }
  return {
    sample: { converted: converted.length, lost: lost.length, minimumEach: MIN_CALIBRATION_SAMPLE },
    signals,
    proposed,
    note: enough ? 'Suggestion based on association in past outcomes, not proof of cause.'
      : `At least ${MIN_CALIBRATION_SAMPLE} converted and ${MIN_CALIBRATION_SAMPLE} lost leads are needed.`,
  }
}

export const ATTRIBUTION_MODELS = ['first_touch', 'last_touch', 'linear', 'position_based'] as const
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number]
export const CREDIT_UNITS = 1_000_000

/** Splits exactly one conversion across ordered touches, in integer millionths. */
export function allocateCredit(model: AttributionModel, touchCount: number): number[] {
  if (touchCount <= 0) return []
  if (touchCount === 1) return [CREDIT_UNITS]
  const weights = Array.from({ length: touchCount }, (_, i) => {
    if (model === 'first_touch') return i === 0 ? 1 : 0
    if (model === 'last_touch') return i === touchCount - 1 ? 1 : 0
    if (model === 'linear') return 1
    if (touchCount === 2) return 0.5
    return i === 0 || i === touchCount - 1 ? 0.4 : 0.2 / (touchCount - 2)
  })
  return apportion(weights, CREDIT_UNITS)
}
