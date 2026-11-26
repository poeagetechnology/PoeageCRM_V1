import type { Timestamp } from 'firebase-admin/firestore'
import type { EventOrigin } from '../leads/lead.types'

export const EVENT_TYPES = [
  'lead.created', 'lead.assigned', 'lead.status_changed', 'lead.follow_up_due', 'lead.inactive',
  'lead.converted', 'lead.duplicate_detected', 'lead.score_threshold_crossed', 'lead.sla_expired',
  'lead.follow_up_overdue', 'lead.conversion_requested', 'lead.customer_replied', 'lead.opted_out',
] as const
export type EventType = (typeof EVENT_TYPES)[number]

export interface DomainEvent {
  id: string
  type: EventType
  version: 1
  workspaceId: string
  leadId: string
  occurredAt: string
  origin: EventOrigin
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

export const JOB_KINDS = [
  'event', 'rule_run', 'rule_action', 'follow_up_due', 'follow_up_overdue', 'sla_check', 'inactivity_check',
  'merge_batch', 'import_commit', 'delivery_send', 'bulk_run', 'sequence_step', 'scheduled_research',
  'rescore', 'digest',
] as const
export type JobKind = (typeof JOB_KINDS)[number]

export type JobState = 'pending' | 'leased' | 'done' | 'dead' | 'cancelled'

export interface Job {
  workspaceId: string
  kind: JobKind
  state: JobState
  dueAt: Timestamp
  attempts: number
  maxAttempts: number
  leaseOwner: string | null
  leaseExpiresAt: Timestamp | null
  payload: Record<string, any>
  lastError: string | null
  createdAt: Timestamp
  updatedAt: Timestamp
  finishedAt: Timestamp | null
}

export const MAX_ATTEMPTS = 5
