import type { Timestamp } from 'firebase-admin/firestore'

export const STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost', 'nurture'] as const
export type LeadStage = (typeof STAGES)[number]

export const OPEN_STAGES: LeadStage[] = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'nurture']
export const isOpenStage = (stage: LeadStage) => OPEN_STAGES.includes(stage)

export const LOSS_REASONS = ['no_response', 'budget', 'timing', 'competitor', 'not_a_fit', 'invalid_enquiry'] as const
export type LossReason = (typeof LOSS_REASONS)[number]

export const PRIORITIES = ['low', 'medium', 'high'] as const
export type LeadPriority = (typeof PRIORITIES)[number]

export const SOURCE_TYPES = ['manual', 'website', 'referral', 'event', 'import', 'partner', 'ad_campaign'] as const

export const CHANNELS = ['email', 'phone', 'whatsapp'] as const
export type Channel = (typeof CHANNELS)[number]
export const CONSENT_STATUSES = ['unknown', 'granted', 'opted_out'] as const
export type ConsentStatus = (typeof CONSENT_STATUSES)[number]

export interface ChannelConsent {
  status: ConsentStatus
  source: string | null
  updatedAt: Timestamp | null
}
export type Consent = Record<Channel, ChannelConsent>

export const INTENT_SIGNALS = ['explicit_enquiry', 'demo_request', 'quote_request'] as const
export type IntentSignal = (typeof INTENT_SIGNALS)[number]

export interface Qualification {
  need?: string
  fit?: string
  authority?: string
  decisionMaker?: boolean | null
  budget?: string
  decisionProcess?: string
  timing?: string
  nextStep?: string
}

export interface ScoreComponent {
  key: 'fit' | 'intent' | 'engagement' | 'readiness' | 'completeness'
  label: string
  weight: number
  points: number
  met: string[]
  missing: string[]
}

export interface ScoreBreakdown {
  total: number
  band: 'priority' | 'promising' | 'developing' | 'unqualified'
  version: string
  components: ScoreComponent[]
  missingInformation: string[]
}

export interface EventOrigin {
  kind: 'user' | 'public' | 'system' | 'automation' | 'provider'
  actorId: string | null
  automationRunId?: string | null
  depth: number
  ruleChain: string[]
}

export interface Lead {
  workspaceId: string
  name: string
  company: string
  contactRole: string | null
  email: string | null
  phone: string | null
  website: string | null
  industry: string | null
  region: string | null
  serviceInterest: string | null
  source: string
  sourceDetail: string | null
  campaignId: string | null
  status: LeadStage
  /** Optional custom-pipeline sub-stage. Always maps to the canonical "status". */
  pipelineStage?: { pipelineId: string; version: number; stageId: string; label: string } | null
  /** Derived from status; lets dashboard totals and list filters share one predicate. */
  isOpen: boolean
  priority: LeadPriority
  score: number
  scoreVersion: string
  scoreBreakdown: ScoreBreakdown
  estimatedValue: number | null
  currency: string | null
  assignedTo: string | null
  nextFollowUpAt: Timestamp | null
  primaryFollowUpId: string | null
  lastContactedAt: Timestamp | null
  firstResponseAt: Timestamp | null
  lastAnsweredCallAt: Timestamp | null
  lastCustomerReplyAt: Timestamp | null
  lastActivityAt: Timestamp
  firstResponseDueAt: Timestamp | null
  slaBreachedAt: Timestamp | null
  engagement: { replies: number; meetings: number; formCompletions: number; interactions: number }
  intentSignals: IntentSignal[]
  consent: Consent
  consentStatus: ConsentStatus
  preferredChannel: Channel | null
  notes: string | null
  qualification: Qualification
  proposal: { summary: string; decisionDate: string | null } | null
  negotiation: { objections: string; decisionDate: string | null; commitment: string | null } | null
  noFollowUpReason: string | null
  lossReason: LossReason | null
  lossNote: string | null
  stagesEntered: Partial<Record<LeadStage, Timestamp>>
  stageEnteredAt: Timestamp
  convertedClientId: string | null
  convertedAt: Timestamp | null
  conversionState: 'none' | 'requested' | 'rejected' | 'converted'
  conversionRequest: {
    requestedBy: string
    requestedAt: Timestamp
    note: string | null
    client: Record<string, unknown> | null
    existingClientId: string | null
    decidedBy?: string
    decidedAt?: Timestamp
    decisionReason?: string | null
  } | null
  archived: boolean
  archivedAt: Timestamp | null
  archivedBy: string | null
  archiveReason: string | null
  mergedIntoId: string | null
  isTest: boolean
  emailKey: string | null
  phoneKey: string | null
  nameKey: string
  companyKey: string
  searchPrefixes: string[]
  intake: { formId: string; submissionId: string } | null
  importId: string | null
  revision: number
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export type LeadRecord = Lead & { id: string }

export const ACTIVITY_TYPES = [
  'created', 'assigned', 'claimed', 'stage_changed', 'reopened', 'field_updated', 'note',
  'call', 'email', 'meeting', 'whatsapp', 'reply', 'intake', 'score_changed',
  'follow_up_created', 'follow_up_rescheduled', 'follow_up_completed', 'follow_up_cancelled',
  'archived', 'restored', 'merged', 'duplicate_detected', 'duplicate_resolved',
  'conversion_requested', 'conversion_decided', 'converted',
  'consent_changed', 'sla_breached', 'automation',
  'research_requested', 'research_reviewed', 'draft_created', 'draft_approved', 'message_sent',
] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]

/** Activity types a person can log by hand. */
export const LOGGABLE_ACTIVITY_TYPES = ['note', 'call', 'email', 'meeting', 'whatsapp', 'reply'] as const
export type LoggableActivityType = (typeof LOGGABLE_ACTIVITY_TYPES)[number]

export const CALL_OUTCOMES = ['answered', 'no_answer', 'voicemail', 'wrong_number'] as const

export const FOLLOW_UP_TYPES = [
  'call', 'email', 'whatsapp', 'meeting', 'task', 'first_response', 'proposal', 'review', 'onboarding',
] as const
export type FollowUpType = (typeof FOLLOW_UP_TYPES)[number]

export interface FollowUp {
  workspaceId: string
  leadId: string
  ownerId: string | null
  type: FollowUpType
  title: string
  notes: string | null
  dueAt: Timestamp
  status: 'pending' | 'completed' | 'cancelled'
  outcome: string | null
  completedAt: Timestamp | null
  completedBy: string | null
  /** Bumped on every schedule change; reminder jobs for older versions are ignored. */
  scheduleVersion: number
  origin: EventOrigin
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
  originalLeadId?: string
}
