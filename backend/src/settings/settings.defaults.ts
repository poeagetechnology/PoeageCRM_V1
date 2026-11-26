import { LeadSettings } from './settings.types'

/** Proposed defaults. Policy values stay unapproved until a workspace admin signs them off. */
export function defaultSettings(): LeadSettings {
  return {
    revision: 0,
    stageLabels: {
      new: 'New', contacted: 'Contacted', qualified: 'Qualified', proposal: 'Proposal',
      negotiation: 'Negotiation', won: 'Won', lost: 'Lost', nurture: 'Nurture',
    },
    stageOrder: ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost', 'nurture'],
    activePipeline: null,
    scoring: {
      version: 1,
      weights: { fit: 30, intent: 25, engagement: 20, readiness: 15, completeness: 10 },
      highPriorityThreshold: 80,
      fit: { industries: [], services: [], regions: [] },
    },
    scoringHistory: [],
    calendar: { timezone: 'Asia/Kolkata', workdays: [1, 2, 3, 4, 5], start: '09:30', end: '18:30', holidays: [] },
    sla: { firstResponseBusinessMinutes: 120, overdueGraceMinutes: 60, staleAfterDays: 14 },
    defaultCountryCode: '+91',
    assignment: { strategy: 'manual', defaultOwnerId: null, eligibleOwnerIds: [], capacityPerOwner: 50 },
    access: {
      teams: [],
      grants: {},
      claimerRoles: ['admin', 'team_lead', 'sales_user'],
      claimerUserIds: [],
      supportPolicy: { approved: false, expiresAt: null },
    },
    conversion: {
      newClientStatus: 'active',
      newClientOnboardingStage: 'onboarded',
      createOnboardingTask: false,
      onboardingTaskDueDays: 2,
    },
    notifications: { emailDigestEnabled: false, assignmentEmailEnabled: false },
    channels: {
      email: { enabled: false, senderName: '', senderAddress: '', requireOptIn: true },
      whatsapp: { enabled: false, approvedTemplates: [] },
    },
    ai: { enabled: false, approvedResearchDomains: [], dailyRequestLimit: 100 },
    retention: { enabled: false, importRowDays: 30, researchDays: 180, jobDays: 30, deliveryDays: 365 },
    campaignSpend: [],
    features: {
      bulkOperations: false, customPipelines: false, advancedAssignment: false, sequences: false, fuzzyMatching: false,
      calibration: false, scheduledResearch: false, recommendations: false, landingPages: false, multiTouchAttribution: false,
    },
    policyApprovals: {},
  }
}

/** Fills keys added after a workspace's settings document was first written. */
export function withDefaults(stored: Partial<LeadSettings> | undefined): LeadSettings {
  const base = defaultSettings()
  if (!stored) return base
  const merged: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(stored)) {
    const current = (base as unknown as Record<string, unknown>)[key]
    merged[key] = current && value && typeof current === 'object' && typeof value === 'object' && !Array.isArray(current)
      ? { ...(current as object), ...(value as object) }
      : value
  }
  return merged as unknown as LeadSettings
}
