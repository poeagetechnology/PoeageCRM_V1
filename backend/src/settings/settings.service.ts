import { Injectable } from '@nestjs/common'
import { Transaction } from 'firebase-admin/firestore'
import { AuditService } from '../audit/audit.service'
import { validateCalendar } from '../common/calendar'
import { Clock } from '../common/clock'
import { ApiError, forbidden, invalid } from '../common/errors'
import { Store } from '../data/store'
import { enqueueJob } from '../jobs/enqueue'
import { STAGES, SOURCE_TYPES } from '../leads/lead.types'
import { validateScoringConfig } from '../leads/scoring'
import type { Actor } from '../policy/actor'
import { PERMISSIONS, ROLES, Role } from '../policy/permissions'
import { defaultSettings, withDefaults } from './settings.defaults'
import { FEATURE_FLAGS, LeadSettings, POLICY_KEYS, PolicyKey, ScoringConfig } from './settings.types'

const DOC_ID = 'current'

/** Which sign-off a change invalidates. */
const POLICY_SECTIONS: Partial<Record<keyof LeadSettings, PolicyKey>> = {
  conversion: 'onboardingDefaults',
  calendar: 'slaCalendar',
  sla: 'slaCalendar',
  retention: 'retention',
}

export type SettingsPatch = Partial<Pick<LeadSettings,
  'stageLabels' | 'stageOrder' | 'scoring' | 'calendar' | 'sla' | 'defaultCountryCode' | 'assignment' | 'access'
  | 'conversion' | 'notifications' | 'channels' | 'ai' | 'retention' | 'campaignSpend' | 'features'>>

export const PATCHABLE_SECTIONS: (keyof SettingsPatch)[] = [
  'stageLabels', 'stageOrder', 'scoring', 'calendar', 'sla', 'defaultCountryCode', 'assignment', 'access',
  'conversion', 'notifications', 'channels', 'ai', 'retention', 'campaignSpend', 'features',
]

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((i) => typeof i === 'string')
const intBetween = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

/** Rejects unknown keys and type mismatches against the default shape. */
function assertShape(value: unknown, template: unknown, path: string) {
  if (isObject(template)) {
    if (!isObject(value)) throw invalid(`${path} must be an object.`)
    for (const [key, child] of Object.entries(value)) {
      if (!(key in template)) throw invalid(`${path}.${key} is not a recognised setting.`)
      assertShape(child, template[key], `${path}.${key}`)
    }
  } else if (Array.isArray(template)) {
    if (!Array.isArray(value)) throw invalid(`${path} must be a list.`)
  } else if (template !== null && typeof value !== typeof template) {
    throw invalid(`${path} must be a ${typeof template}.`)
  }
}

export function validateSettings(s: LeadSettings) {
  const labels = Object.entries(s.stageLabels)
  if (labels.length !== STAGES.length || labels.some(([k, v]) => !STAGES.includes(k as never) || typeof v !== 'string' || !v.trim() || v.length > 40)) {
    throw invalid('Every canonical stage needs a label of 1-40 characters.')
  }
  if (s.stageOrder.length !== STAGES.length || new Set(s.stageOrder).size !== STAGES.length || s.stageOrder.some((x) => !STAGES.includes(x))) {
    throw invalid('Stage order must list every canonical stage exactly once.')
  }
  validateScoringConfig(s.scoring)
  for (const key of ['industries', 'services', 'regions'] as const) {
    if (!isStringArray(s.scoring.fit?.[key])) throw invalid(`Scoring target ${key} must be a list of text values.`)
  }
  if (!isStringArray(s.calendar.holidays) || !Array.isArray(s.calendar.workdays)) throw invalid('The business calendar is incomplete.')
  const calendarError = validateCalendar(s.calendar)
  if (calendarError) throw invalid(calendarError)
  if (!intBetween(s.sla.firstResponseBusinessMinutes, 5, 100_000)) throw invalid('The first-response SLA must be at least 5 business minutes.')
  if (!intBetween(s.sla.overdueGraceMinutes, 0, 10_080)) throw invalid('The overdue grace period must be 0-10080 minutes.')
  if (!intBetween(s.sla.staleAfterDays, 1, 365)) throw invalid('The stale-lead threshold must be 1-365 days.')
  if (!/^\+\d{1,3}$/.test(s.defaultCountryCode)) throw invalid('The default country code must look like +91.')

  const a = s.assignment
  if (!['manual', 'default_owner', 'round_robin', 'capacity'].includes(a.strategy)) throw invalid('Unknown assignment strategy.')
  if (!isStringArray(a.eligibleOwnerIds)) throw invalid('Eligible owners must be a list of user IDs.')
  if (!intBetween(a.capacityPerOwner, 1, 10_000)) throw invalid('Capacity per owner must be 1-10000.')
  if (a.defaultOwnerId !== null && typeof a.defaultOwnerId !== 'string') throw invalid('The default owner is invalid.')
  if ((a.strategy === 'round_robin' || a.strategy === 'capacity') && !s.features.advancedAssignment) {
    throw invalid('Enable the advanced assignment feature before choosing round-robin or capacity routing.')
  }

  const access = s.access
  if (!Array.isArray(access.teams) || access.teams.some((t) => !isObject(t) || typeof t.id !== 'string' || !t.id
    || typeof t.name !== 'string' || !isStringArray(t.leadIds) || !isStringArray(t.memberIds))) {
    throw invalid('Each team needs an id, a name, leadIds and memberIds.')
  }
  if (!isObject(access.grants)) throw invalid('Permission grants must be keyed by user ID.')
  for (const grants of Object.values(access.grants)) {
    if (!Array.isArray(grants) || grants.some((g) => !PERMISSIONS.includes(g?.permission) || !['own', 'team', 'workspace'].includes(g?.scope))) {
      throw invalid('A permission grant needs a known permission and a scope of own, team or workspace.')
    }
  }
  if (!Array.isArray(access.claimerRoles) || access.claimerRoles.some((r) => !ROLES.includes(r as Role))) throw invalid('Unknown claimer role.')
  if (!isStringArray(access.claimerUserIds)) throw invalid('Claimers must be a list of user IDs.')
  const support = access.supportPolicy
  if (support.approved && (!support.expiresAt || Number.isNaN(new Date(support.expiresAt).getTime()))) {
    throw invalid('An approved support policy needs an expiry date.')
  }

  if (!['active', 'inactive', 'prospect'].includes(s.conversion.newClientStatus)) throw invalid('Unknown client status.')
  if (!['lead', 'proposal', 'negotiation', 'onboarded', 'completed'].includes(s.conversion.newClientOnboardingStage)) {
    throw invalid('Unknown onboarding stage.')
  }
  if (!intBetween(s.conversion.onboardingTaskDueDays, 0, 90)) throw invalid('Onboarding task due days must be 0-90.')

  if (s.channels.email.enabled && !(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.channels.email.senderAddress) && s.channels.email.senderName.trim())) {
    throw invalid('Enabling email needs a verified sender name and address.')
  }
  if (s.channels.whatsapp.approvedTemplates.some((t) => !isObject(t) || typeof t.name !== 'string' || !t.name || typeof t.body !== 'string')) {
    throw invalid('Each WhatsApp template needs a name and body.')
  }
  if (s.channels.whatsapp.enabled && !s.channels.whatsapp.approvedTemplates.length) {
    throw invalid('Enabling WhatsApp needs at least one provider-approved template.')
  }
  if (!isStringArray(s.ai.approvedResearchDomains) || s.ai.approvedResearchDomains.some((d) => !/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(d))) {
    throw invalid('Research domains must be plain host names such as example.com.')
  }
  if (!intBetween(s.ai.dailyRequestLimit, 1, 10_000)) throw invalid('The daily AI request limit must be 1-10000.')
  for (const key of ['importRowDays', 'researchDays', 'jobDays', 'deliveryDays'] as const) {
    if (!intBetween(s.retention[key], 1, 3650)) throw invalid(`Retention ${key} must be 1-3650 days.`)
  }
  if (s.campaignSpend.some((c) => !isObject(c) || !c.campaignId || typeof c.amount !== 'number' || !Number.isFinite(c.amount) || c.amount < 0
    || !/^[A-Z]{3}$/.test(String(c.currency)) || !String(c.sourceNote ?? '').trim())) {
    throw invalid('Campaign spend needs a campaign, a non-negative amount, a 3-letter currency and a note naming the data source.')
  }
  if (Object.keys(s.features).some((f) => !FEATURE_FLAGS.includes(f as never))) throw invalid('Unknown feature flag.')
}

@Injectable()
export class SettingsService {
  constructor(private readonly store: Store, private readonly audit: AuditService, private readonly clock: Clock) {}

  ref(workspaceId: string) {
    return this.store.doc(workspaceId, 'leadSettings', DOC_ID)
  }

  async get(workspaceId: string): Promise<LeadSettings> {
    const snap = await this.ref(workspaceId).get()
    return withDefaults(snap.data() as Partial<LeadSettings> | undefined)
  }

  async getInTx(tx: Transaction, workspaceId: string): Promise<LeadSettings> {
    const snap = await tx.get(this.ref(workspaceId))
    return withDefaults(snap.data() as Partial<LeadSettings> | undefined)
  }

  requireFeature(settings: LeadSettings, feature: keyof LeadSettings['features']) {
    if (!settings.features[feature]) throw new ApiError('FEATURE_DISABLED', `The ${feature} feature is not enabled for this workspace.`)
  }

  /** What any member with lead access needs to render the screens. */
  publicView(settings: LeadSettings) {
    const { stageLabels, stageOrder, activePipeline, scoring, calendar, sla, conversion, features, policyApprovals, channels, ai, assignment, defaultCountryCode } = settings
    return {
      revision: settings.revision, stageLabels, stageOrder, activePipeline, scoring, calendar, sla, conversion, features,
      policyApprovals, defaultCountryCode,
      assignment: { strategy: assignment.strategy },
      channels: {
        email: { enabled: channels.email.enabled, requireOptIn: channels.email.requireOptIn },
        whatsapp: { enabled: channels.whatsapp.enabled, approvedTemplates: channels.whatsapp.approvedTemplates },
      },
      ai: { enabled: ai.enabled },
    }
  }

  async update(actor: Actor, patch: SettingsPatch, expectedRevision: number): Promise<LeadSettings> {
    actor.require('settings.edit')
    const unknownSections = Object.keys(patch).filter((k) => !PATCHABLE_SECTIONS.includes(k as keyof SettingsPatch))
    if (unknownSections.length) throw invalid(`Unknown settings section: ${unknownSections.join(', ')}.`)
    if (!Object.keys(patch).length) throw invalid('Nothing to update.')

    const template = defaultSettings() as unknown as Record<string, unknown>
    for (const [section, value] of Object.entries(patch)) {
      // Free-form maps and nullable values are validated field-by-field below.
      if (!['access', 'assignment'].includes(section)) assertShape(value, template[section], section)
      else if (!isObject(value)) throw invalid(`${section} must be an object.`)
      else for (const key of Object.keys(value)) {
        if (!(key in (template[section] as object))) throw invalid(`${section}.${key} is not a recognised setting.`)
      }
    }

    return this.store.db.runTransaction(async (tx) => {
      const current = await this.getInTx(tx, actor.workspaceId)
      if (current.revision !== expectedRevision) {
        throw new ApiError('REVISION_CONFLICT', 'Settings were changed by someone else. Reload and try again.', { currentRevision: current.revision })
      }
      const now = this.clock.now()
      const next: LeadSettings = { ...current, policyApprovals: { ...current.policyApprovals } }
      for (const [section, value] of Object.entries(patch) as [keyof SettingsPatch, any][]) {
        ;(next as any)[section] = isObject(value) ? { ...(current as any)[section], ...value } : value
        const policy = POLICY_SECTIONS[section]
        if (policy) delete next.policyApprovals[policy]
      }
      if (patch.access) {
        delete next.policyApprovals.teamVisibility
        delete next.policyApprovals.conversionAuthority
        delete next.policyApprovals.supportAccess
      }

      let rescore = false
      if (patch.scoring) {
        const proposed = next.scoring as ScoringConfig
        const changed = JSON.stringify({ ...proposed, version: 0 }) !== JSON.stringify({ ...current.scoring, version: 0 })
        next.scoring = { ...proposed, version: changed ? current.scoring.version + 1 : current.scoring.version }
        if (changed) {
          next.scoringHistory = [...current.scoringHistory, { ...current.scoring, replacedAt: now.toISOString(), replacedBy: actor.uid }].slice(-20)
          rescore = true
        }
      }
      validateSettings(next)

      next.revision = current.revision + 1
      tx.set(this.ref(actor.workspaceId), next)
      if (rescore) enqueueJob(tx, this.store, actor.workspaceId, 'rescore', { scoringVersion: next.scoring.version }, { now, id: `rescore-v${next.scoring.version}` })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
        action: 'settings.updated', details: { sections: Object.keys(patch), revision: next.revision },
      })
      return next
    })
  }

  async approvePolicy(actor: Actor, policy: PolicyKey): Promise<LeadSettings> {
    actor.require('settings.edit')
    if (actor.role !== 'admin') throw forbidden('Only a workspace admin can sign off a policy.')
    if (!POLICY_KEYS.includes(policy)) throw invalid('Unknown policy.')
    return this.store.db.runTransaction(async (tx) => {
      const current = await this.getInTx(tx, actor.workspaceId)
      const next = {
        ...current,
        revision: current.revision + 1,
        policyApprovals: { ...current.policyApprovals, [policy]: { approvedBy: actor.uid, approvedAt: this.clock.now().toISOString() } },
      }
      tx.set(this.ref(actor.workspaceId), next)
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'settings.policy_approved', details: { policy } })
      return next
    })
  }

  async sources(workspaceId: string): Promise<{ id: string; label: string; type: string; active: boolean }[]> {
    const snap = await this.store.col(workspaceId, 'leadSources').limit(200).get()
    if (snap.empty) {
      return SOURCE_TYPES.map((type) => ({ id: type, type, active: true, label: type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) }))
    }
    return snap.docs.map((d) => ({ id: d.id, label: d.get('label'), type: d.get('type'), active: d.get('active') !== false }))
  }

  async saveSources(actor: Actor, sources: { id: string; label: string; type: string; active: boolean }[]) {
    actor.require('settings.edit')
    if (!sources.length || sources.length > 100) throw invalid('Provide between 1 and 100 sources.')
    const ids = new Set<string>()
    for (const s of sources) {
      if (!/^[a-z0-9_-]{1,40}$/.test(s.id) || ids.has(s.id)) throw invalid('Source IDs must be unique, lower-case slugs.')
      if (!s.label?.trim() || s.label.length > 60) throw invalid('Each source needs a label of 1-60 characters.')
      if (!SOURCE_TYPES.includes(s.type as never)) throw invalid('Unknown source type.')
      ids.add(s.id)
    }
    const existing = await this.store.col(actor.workspaceId, 'leadSources').limit(500).get()
    const batch = this.store.db.batch()
    const base = existing.empty ? await this.sources(actor.workspaceId) : existing.docs.map((d) => ({ id: d.id, ...d.data() }) as any)
    // Sources in use are deactivated rather than deleted so historical attribution stays readable.
    for (const old of base) {
      if (!ids.has(old.id)) batch.set(this.store.doc(actor.workspaceId, 'leadSources', old.id), { workspaceId: actor.workspaceId, label: old.label, type: old.type, active: false })
    }
    for (const s of sources) {
      batch.set(this.store.doc(actor.workspaceId, 'leadSources', s.id), { workspaceId: actor.workspaceId, label: s.label.trim(), type: s.type, active: s.active !== false })
    }
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'settings.sources_updated', details: { count: sources.length } })
    await batch.commit()
    return this.sources(actor.workspaceId)
  }
}
