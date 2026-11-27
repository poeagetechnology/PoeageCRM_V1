import { invalid } from '../common/errors'
import { normalizeText } from '../common/normalize'
import { EVENT_TYPES } from '../jobs/job.types'
import { FOLLOW_UP_TYPES, PRIORITIES } from '../leads/lead.types'
import { ACTION_TYPES, AutomationRule, Condition, CONDITION_FIELDS, CONDITION_OPS, NOTIFY_TARGETS } from './rule.types'

export function evaluateCondition(condition: Condition, lead: Record<string, unknown>): boolean {
  const actual = lead[condition.field]
  const same = (a: unknown, b: unknown) =>
    typeof a === 'string' && typeof b === 'string' ? normalizeText(a) === normalizeText(b) : a === b
  switch (condition.op) {
    case 'eq': return same(actual, condition.value)
    case 'neq': return !same(actual, condition.value)
    case 'in': return Array.isArray(condition.value) && condition.value.some((v) => same(actual, v))
    case 'gte': return typeof actual === 'number' && actual >= Number(condition.value)
    case 'lte': return typeof actual === 'number' && actual <= Number(condition.value)
    case 'empty': return actual === null || actual === undefined || actual === ''
    case 'not_empty': return !(actual === null || actual === undefined || actual === '')
  }
}

export const evaluateConditions = (conditions: Condition[], lead: Record<string, unknown>) =>
  conditions.map((condition) => ({ condition, matched: evaluateCondition(condition, lead) }))

export function validateRuleDefinition(rule: Pick<AutomationRule, 'trigger' | 'conditions' | 'actions' | 'limits'>) {
  if (!EVENT_TYPES.includes(rule.trigger)) throw invalid('Unknown trigger.')
  if (!Array.isArray(rule.conditions) || rule.conditions.length > 10) throw invalid('A rule has at most 10 conditions.')
  for (const c of rule.conditions) {
    if (!CONDITION_FIELDS.includes(c?.field) || !CONDITION_OPS.includes(c?.op)) throw invalid('Unknown condition field or operator.')
    if (!['empty', 'not_empty'].includes(c.op) && (c.value === undefined || c.value === null || c.value === '')) {
      throw invalid(`The condition on ${c.field} needs a value.`)
    }
    if (c.op === 'in' && !Array.isArray(c.value)) throw invalid('"in" needs a list of values.')
  }
  if (!Array.isArray(rule.actions) || !rule.actions.length || rule.actions.length > 10) throw invalid('A rule needs 1-10 actions.')
  for (const action of rule.actions) {
    if (!ACTION_TYPES.includes(action?.type)) throw invalid('Unknown action. Automations cannot send customer messages.')
    const p = action.params ?? {}
    if (action.type === 'create_follow_up') {
      if (!FOLLOW_UP_TYPES.includes(p.followUpType as never) || !p.title?.trim()) throw invalid('A follow-up action needs a type and a title.')
      if (p.dueInBusinessMinutes !== undefined && (!Number.isInteger(p.dueInBusinessMinutes) || p.dueInBusinessMinutes < 0 || p.dueInBusinessMinutes > 100_000)) {
        throw invalid('Follow-up due time must be 0-100000 business minutes.')
      }
    }
    if (action.type === 'notify' && (!NOTIFY_TARGETS.includes(p.target as never) || !p.message?.trim())) {
      throw invalid('A notification needs a target and a message.')
    }
    if (action.type === 'set_priority' && !PRIORITIES.includes(p.priority as never)) throw invalid('Choose a priority.')
    if (action.type === 'add_note' && !p.message?.trim()) throw invalid('A note action needs a message.')
    if (action.delayBusinessMinutes !== undefined && (!Number.isInteger(action.delayBusinessMinutes) || action.delayBusinessMinutes < 0 || action.delayBusinessMinutes > 100_000)) {
      throw invalid('Delay must be 0-100000 business minutes.')
    }
  }
  const { maxRunsPerLead, cooldownMinutes } = rule.limits
  for (const value of [maxRunsPerLead, cooldownMinutes]) {
    if (value !== null && (!Number.isInteger(value) || value < 1)) throw invalid('Limits must be positive whole numbers or empty.')
  }
}
