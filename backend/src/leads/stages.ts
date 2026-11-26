import { ApiError, invalid } from '../common/errors'
import { Lead, LeadStage, LOSS_REASONS, LossReason, Qualification } from './lead.types'

export const FUNNEL: LeadStage[] = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won']

/** Ordinary moves, available to anyone who may change the stage. */
export const NORMAL_TRANSITIONS: Record<LeadStage, LeadStage[]> = {
  new: ['contacted', 'nurture', 'lost'],
  contacted: ['qualified', 'nurture', 'lost'],
  qualified: ['contacted', 'proposal', 'nurture', 'lost'],
  proposal: ['qualified', 'negotiation', 'won', 'nurture', 'lost'],
  negotiation: ['proposal', 'won', 'nurture', 'lost'],
  nurture: ['contacted', 'qualified', 'lost'],
  won: [],
  lost: [],
}

/** Documented forward skips; require the lead.transition.skip permission. */
export const SKIP_TRANSITIONS: Record<LeadStage, LeadStage[]> = {
  new: ['qualified', 'proposal', 'negotiation', 'won'],
  contacted: ['proposal', 'negotiation', 'won'],
  qualified: ['negotiation', 'won'],
  proposal: [],
  negotiation: [],
  nurture: ['proposal', 'negotiation', 'won'],
  won: [],
  lost: [],
}

/** A Lost lead only comes back through an explicit reopen. */
export const REOPEN_TARGETS: LeadStage[] = ['new', 'contacted', 'qualified', 'nurture']

export function allowedTargets(from: LeadStage, canSkip: boolean): LeadStage[] {
  return [...NORMAL_TRANSITIONS[from], ...(canSkip ? SKIP_TRANSITIONS[from] : [])]
}

export function assertTransition(from: LeadStage, to: LeadStage, canSkip: boolean): { skipped: boolean } {
  if (from === to) throw new ApiError('INVALID_TRANSITION', `The lead is already in the ${to} stage.`)
  if (from === 'lost') throw new ApiError('INVALID_TRANSITION', 'Reopen this lost lead before changing its stage.')
  if (from === 'won') throw new ApiError('INVALID_TRANSITION', 'A Won lead records an agreement and cannot move to another stage.')
  if (NORMAL_TRANSITIONS[from].includes(to)) return { skipped: false }
  if (SKIP_TRANSITIONS[from].includes(to)) {
    if (canSkip) return { skipped: true }
    throw new ApiError('FORBIDDEN', `Skipping from ${from} to ${to} requires additional permission.`)
  }
  throw new ApiError('INVALID_TRANSITION', `A lead cannot move from ${from} to ${to}.`)
}

export interface StageEvidence {
  /** True when a contact attempt is already logged or is being logged with this change. */
  hasContactAttempt: boolean
  /** True when a pending follow-up exists or is being created with this change. */
  hasNextAction: boolean
  noFollowUpReason?: string | null
  qualification: Qualification
  proposal?: Lead['proposal']
  negotiation?: Lead['negotiation']
  lossReason?: LossReason | null
}

const filled = (value: unknown) => typeof value === 'string' && value.trim().length > 0

export const QUALIFICATION_REQUIRED: (keyof Qualification)[] = ['need', 'fit', 'authority', 'budget', 'timing', 'nextStep']

/** Information each target stage must capture. "unknown" is a valid answer; blanks are not. */
export function missingStageRequirements(to: LeadStage, evidence: StageEvidence): Record<string, string> {
  const missing: Record<string, string> = {}
  if (to === 'contacted' && !evidence.hasContactAttempt) {
    missing.contactAttempt = 'Record the contact attempt and its outcome.'
  }
  if (to === 'qualified') {
    for (const key of QUALIFICATION_REQUIRED) {
      const value = evidence.qualification[key]
      if (!filled(value)) missing[`qualification.${key}`] = `Answer "${key}" (write "unknown" if it is not known).`
      else if ((key === 'need' || key === 'fit') && String(value).trim().toLowerCase() === 'unknown') {
        missing[`qualification.${key}`] = `A qualified lead needs an understood ${key}.`
      }
    }
  }
  if (to === 'proposal' && !filled(evidence.proposal?.summary)) {
    missing['proposal.summary'] = 'Record the offer that was shared.'
  }
  if (to === 'negotiation') {
    if (!filled(evidence.negotiation?.objections)) missing['negotiation.objections'] = 'Record objections (write "none" if there are none).'
    if (!filled(evidence.negotiation?.decisionDate) && !filled(evidence.negotiation?.commitment)) {
      missing['negotiation.decisionDate'] = 'Record a decision date or a commitment.'
    }
  }
  if (to === 'lost' && !(evidence.lossReason && LOSS_REASONS.includes(evidence.lossReason))) {
    missing.lossReason = 'Choose why the lead was lost.'
  }
  if (to === 'proposal' && !evidence.hasNextAction) {
    missing.followUp = 'Schedule the proposal follow-up.'
  } else if (['contacted', 'qualified', 'negotiation', 'nurture'].includes(to)
    && !evidence.hasNextAction && !filled(evidence.noFollowUpReason)) {
    missing.followUp = 'Schedule a next action or explain why none is needed.'
  }
  return missing
}

export function assertStageRequirements(to: LeadStage, evidence: StageEvidence) {
  const missing = missingStageRequirements(to, evidence)
  if (Object.keys(missing).length) throw invalid(`More information is needed to move to ${to}.`, missing)
}
