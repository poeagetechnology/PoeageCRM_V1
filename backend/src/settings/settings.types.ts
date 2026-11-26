import type { BusinessCalendar } from '../common/calendar'
import type { LeadStage } from '../leads/lead.types'
import type { Permission, PermissionScope, Role } from '../policy/permissions'

export const FEATURE_FLAGS = [
  'bulkOperations', 'customPipelines', 'advancedAssignment', 'sequences', 'fuzzyMatching',
  'calibration', 'scheduledResearch', 'recommendations', 'landingPages', 'multiTouchAttribution',
] as const
export type FeatureFlag = (typeof FEATURE_FLAGS)[number]

/** Policies the specification leaves to a product owner. They stay "proposed" until signed off. */
export const POLICY_KEYS = ['conversionAuthority', 'onboardingDefaults', 'teamVisibility', 'slaCalendar', 'retention', 'supportAccess'] as const
export type PolicyKey = (typeof POLICY_KEYS)[number]

export interface ScoringConfig {
  version: number
  weights: { fit: number; intent: number; engagement: number; readiness: number; completeness: number }
  highPriorityThreshold: number
  fit: { industries: string[]; services: string[]; regions: string[] }
}

export interface PipelineStage {
  id: string
  label: string
  /** Reporting category. Business rules and metrics always use this canonical stage. */
  canonical: LeadStage
}
export interface Pipeline {
  id: string
  name: string
  version: number
  stages: PipelineStage[]
}

export interface Team {
  id: string
  name: string
  leadIds: string[]
  memberIds: string[]
}

export interface PermissionGrant {
  permission: Permission
  scope: Exclude<PermissionScope, 'none'>
}

export interface LeadSettings {
  revision: number
  stageLabels: Record<LeadStage, string>
  stageOrder: LeadStage[]
  activePipeline: Pipeline | null
  scoring: ScoringConfig
  scoringHistory: (ScoringConfig & { replacedAt: string; replacedBy: string })[]
  calendar: BusinessCalendar
  sla: { firstResponseBusinessMinutes: number; overdueGraceMinutes: number; staleAfterDays: number }
  defaultCountryCode: string
  assignment: {
    strategy: 'manual' | 'default_owner' | 'round_robin' | 'capacity'
    defaultOwnerId: string | null
    eligibleOwnerIds: string[]
    capacityPerOwner: number
  }
  access: {
    teams: Team[]
    grants: Record<string, PermissionGrant[]>
    claimerRoles: Role[]
    claimerUserIds: string[]
    supportPolicy: { approved: boolean; expiresAt: string | null }
  }
  conversion: {
    newClientStatus: 'active' | 'inactive' | 'prospect'
    newClientOnboardingStage: 'lead' | 'proposal' | 'negotiation' | 'onboarded' | 'completed'
    createOnboardingTask: boolean
    onboardingTaskDueDays: number
  }
  notifications: { emailDigestEnabled: boolean; assignmentEmailEnabled: boolean }
  channels: {
    email: { enabled: boolean; senderName: string; senderAddress: string; requireOptIn: boolean }
    whatsapp: { enabled: boolean; approvedTemplates: { name: string; body: string }[] }
  }
  ai: { enabled: boolean; approvedResearchDomains: string[]; dailyRequestLimit: number }
  retention: {
    enabled: boolean
    importRowDays: number
    researchDays: number
    jobDays: number
    deliveryDays: number
  }
  campaignSpend: { campaignId: string; amount: number; currency: string; sourceNote: string }[]
  features: Record<FeatureFlag, boolean>
  policyApprovals: Partial<Record<PolicyKey, { approvedBy: string; approvedAt: string }>>
}
