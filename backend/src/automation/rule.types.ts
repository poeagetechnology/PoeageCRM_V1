import type { Timestamp } from 'firebase-admin/firestore'
import type { EventType } from '../jobs/job.types'
import type { EventOrigin } from '../leads/lead.types'

export const MAX_CHAIN_DEPTH = 5

export const CONDITION_FIELDS = [
  'source', 'status', 'priority', 'score', 'industry', 'region', 'serviceInterest', 'assignedTo', 'campaignId', 'consentStatus',
] as const
export const CONDITION_OPS = ['eq', 'neq', 'in', 'gte', 'lte', 'empty', 'not_empty'] as const

export interface Condition {
  field: (typeof CONDITION_FIELDS)[number]
  op: (typeof CONDITION_OPS)[number]
  value?: string | number | string[] | null
}

/** There is deliberately no action that messages a customer: outbound always needs human approval. */
export const ACTION_TYPES = [
  'assign_owner', 'create_follow_up', 'notify', 'set_priority', 'record_sla_breach', 'convert_or_request', 'add_note',
] as const
export type ActionType = (typeof ACTION_TYPES)[number]

export const NOTIFY_TARGETS = ['owner', 'team_lead', 'admins', 'reviewers'] as const

export interface RuleAction {
  type: ActionType
  params?: {
    followUpType?: string
    title?: string
    dueInBusinessMinutes?: number
    target?: (typeof NOTIFY_TARGETS)[number]
    message?: string
    priority?: 'low' | 'medium' | 'high'
  }
  delayBusinessMinutes?: number
}

export interface AutomationRule {
  workspaceId: string
  name: string
  description: string
  trigger: EventType
  conditions: Condition[]
  actions: RuleAction[]
  enabled: boolean
  paused: boolean
  version: number
  limits: { maxRunsPerLead: number | null; cooldownMinutes: number | null }
  starterKey: string | null
  createdBy: string
  updatedBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}
export type RuleRecord = AutomationRule & { id: string }

export type ActionStatus = 'pending' | 'scheduled' | 'success' | 'skipped' | 'failed'

export interface RunAction {
  index: number
  type: ActionType
  status: ActionStatus
  detail: string | null
  completedAt: Timestamp | null
}

export interface AutomationRun {
  workspaceId: string
  ruleId: string
  ruleVersion: number
  ruleName: string
  /** Snapshot, so history stays explainable after the rule is edited. */
  rule: Pick<AutomationRule, 'trigger' | 'conditions' | 'actions'>
  leadId: string
  eventId: string
  eventType: EventType
  idempotencyKey: string
  status: 'pending' | 'success' | 'skipped' | 'failed' | 'retrying'
  skipReason: string | null
  attempts: number
  actions: RunAction[]
  origin: EventOrigin
  lastError: string | null
  createdAt: Timestamp
  updatedAt: Timestamp
  finishedAt: Timestamp | null
}
