// Bulk operations, custom pipelines, fuzzy matching, calibration, scheduled
// research, landing pages and multi-touch attribution. Each is feature-flagged.
import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { ResearchService } from '../ai/research.service'
import { AuditService } from '../audit/audit.service'
import { Clock } from '../common/clock'
import { ApiError, forbidden, invalid, notFound } from '../common/errors'
import { describeError, log } from '../common/logger'
import { parseDate, serialize, ts } from '../common/serialize'
import { safeId, Store } from '../data/store'
import { IntakeService } from '../intake/intake.service'
import { enqueueJob } from '../jobs/enqueue'
import {
  DomainContext, pairKey, readLeadForWrite, writeActivity, writeDuplicateReviews, writeLeadUpdate,
} from '../leads/lead-domain'
import { Lead, LeadRecord, STAGES } from '../leads/lead.types'
import { LeadsService } from '../leads/leads.service'
import type { Actor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import type { FeatureFlag, Pipeline } from '../settings/settings.types'
import { MembershipService } from '../workspace/membership.service'
import {
  allocateCredit, AttributionModel, ATTRIBUTION_MODELS, calibrate, companySimilarity, CREDIT_UNITS,
} from './analysis'
import type {
  BulkPreviewDto, LandingPageDto, PipelineDto, ResearchScheduleDto, UpdateResearchScheduleDto,
} from './advanced.dto'

const DAY = 86_400_000

interface BulkItem {
  leadId: string
  revision: number | null
  allowed: boolean
  label: string
  result: 'pending' | 'success' | 'failed' | 'skipped'
  reason: string | null
}

@Injectable()
export class AdvancedService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly leads: LeadsService,
    private readonly research: ResearchService,
    private readonly intake: IntakeService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private async feature(workspaceId: string, flag: FeatureFlag) {
    const settings = await this.settings.get(workspaceId)
    this.settings.requireFeature(settings, flag)
    return settings
  }

  // ─── Bulk operations ────────────────────────────────────

  private bulkPermission(action: string) {
    return action === 'assign' ? ('lead.assign' as const) : action === 'archive' ? ('lead.archive' as const) : ('lead.edit' as const)
  }

  /** Authorizes every item before anything changes. */
  async bulkPreview(actor: Actor, dto: BulkPreviewDto) {
    actor.require('lead.bulk')
    await this.feature(actor.workspaceId, 'bulkOperations')
    if (dto.action === 'assign' && dto.assigneeId) await this.leads.assertEligibleOwner(actor.workspaceId, dto.assigneeId)
    if (dto.action === 'assign' && dto.assigneeId === undefined) throw invalid('Choose the new owner.')
    if (dto.action === 'set_priority' && !dto.priority) throw invalid('Choose a priority.')
    if (dto.action === 'archive' && !dto.reason?.trim()) throw invalid('Give a reason for archiving.')
    const ids = [...new Set(dto.leadIds)]
    const snaps = await this.store.db.getAll(...ids.map((id) => this.store.doc(actor.workspaceId, 'leads', id)))
    const permission = this.bulkPermission(dto.action)
    const items: BulkItem[] = snaps.map((snap, i) => {
      const lead = snap.data() as Lead | undefined
      const visible = lead && actor.allows('lead.read', lead)
      const allowed = Boolean(visible && !lead!.mergedIntoId && !lead!.archived && actor.allows(permission, lead!)
        && !(dto.action === 'assign' && actor.scope('lead.assign') === 'team' && dto.assigneeId && !actor.teamMemberIds.includes(dto.assigneeId)))
      return {
        leadId: ids[i], revision: visible ? lead!.revision : null, allowed,
        label: visible ? `${lead!.name} · ${lead!.company}` : 'Unavailable record',
        result: allowed ? 'pending' : 'skipped', reason: allowed ? null : visible ? 'Not permitted for this record' : 'Not found',
      }
    })
    const ref = this.store.col(actor.workspaceId, 'leadBulkJobs').doc()
    const job = {
      workspaceId: actor.workspaceId, createdBy: actor.uid, action: dto.action,
      params: { assigneeId: dto.assigneeId ?? null, priority: dto.priority ?? null, reason: dto.reason ?? null },
      items, state: 'previewed', createdAt: ts(this.clock.now()),
    }
    await ref.set(job)
    return serialize<any>({ id: ref.id, ...job })
  }

  async bulkStatus(actor: Actor, id: string) {
    actor.require('lead.bulk')
    const snap = await this.store.doc(actor.workspaceId, 'leadBulkJobs', id).get()
    if (!snap.exists || snap.get('createdBy') !== actor.uid) throw notFound('Bulk operation')
    const items = snap.get('items') as BulkItem[]
    const count = (r: string) => items.filter((i) => i.result === r).length
    return serialize<any>({ id, ...snap.data(), summary: { success: count('success'), failed: count('failed'), skipped: count('skipped'), pending: count('pending') } })
  }

  async bulkExecute(actor: Actor, id: string) {
    await this.bulkStatus(actor, id)
    await this.feature(actor.workspaceId, 'bulkOperations')
    const ref = this.store.doc(actor.workspaceId, 'leadBulkJobs', id)
    await this.store.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      if (!['previewed', 'failed'].includes(snap.get('state'))) return
      const now = this.clock.now()
      tx.update(ref, { state: 'running' })
      enqueueJob(tx, this.store, actor.workspaceId, 'bulk_run', { bulkId: id }, { now, id: `bulk-${id}` })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.bulk_started', details: { bulkId: id, action: snap.get('action') } })
    })
    return this.bulkStatus(actor, id)
  }

  /** Resumable: each item's result is saved before the next one starts. */
  async bulkProcess(workspaceId: string, id: string) {
    const ref = this.store.doc(workspaceId, 'leadBulkJobs', id)
    const snap = await ref.get()
    if (!snap.exists || snap.get('state') !== 'running') return
    const actor = await this.members.actorFor(workspaceId, { uid: snap.get('createdBy'), email: '', name: 'Bulk operation' })
    if (!actor) {
      await ref.update({ state: 'failed' })
      return
    }
    const items = snap.get('items') as BulkItem[]
    const { action, params } = snap.data() as { action: string; params: any }
    for (const item of items) {
      if (item.result !== 'pending') continue
      try {
        const revision = item.revision!
        if (action === 'assign') await this.leads.assign(actor, item.leadId, { revision, assigneeId: params.assigneeId, reason: 'Bulk operation' })
        else if (action === 'archive') await this.leads.archive(actor, item.leadId, { revision, reason: params.reason })
        else await this.leads.update(actor, item.leadId, { revision, priority: params.priority })
        item.result = 'success'
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        item.result = 'failed'
        item.reason = error.code === 'REVISION_CONFLICT' ? 'Changed since the preview' : error.message
      }
      await ref.update({ items })
    }
    await ref.update({ state: 'completed' })
  }

  // ─── Custom pipelines ───────────────────────────────────

  async pipelines(actor: Actor) {
    actor.require('lead.read')
    const [snap, settings] = await Promise.all([this.store.col(actor.workspaceId, 'leadPipelines').limit(50).get(), this.settings.get(actor.workspaceId)])
    return { active: settings.activePipeline, items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })) }
  }

  async savePipeline(actor: Actor, dto: PipelineDto, id?: string) {
    actor.require('settings.edit')
    await this.feature(actor.workspaceId, 'customPipelines')
    const stages = dto.stages as unknown as Pipeline['stages']
    if (stages.some((s) => !s?.id || !/^[a-z0-9_-]{1,40}$/.test(s.id) || !s.label?.trim() || !STAGES.includes(s.canonical))) {
      throw invalid('Every stage needs a slug id, a label and a canonical reporting stage.')
    }
    if (new Set(stages.map((s) => s.id)).size !== stages.length) throw invalid('Stage IDs must be unique.')
    const unmapped = STAGES.filter((c) => !stages.some((s) => s.canonical === c))
    if (unmapped.length) throw invalid(`Map at least one stage to each reporting stage. Missing: ${unmapped.join(', ')}.`)
    const ref = id ? this.store.doc(actor.workspaceId, 'leadPipelines', id) : this.store.col(actor.workspaceId, 'leadPipelines').doc()
    const existing = await ref.get()
    if (id && !existing.exists) throw notFound('Pipeline')
    const pipeline = { workspaceId: actor.workspaceId, name: dto.name, version: (existing.get('version') ?? 0) + 1, stages }
    const batch = this.store.db.batch()
    batch.set(ref, pipeline)
    // Old versions stay, so leads referring to them remain explainable.
    batch.set(ref.collection('versions').doc(String(pipeline.version)), pipeline)
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'pipeline.saved', details: { id: ref.id, version: pipeline.version } })
    await batch.commit()
    return { id: ref.id, ...pipeline }
  }

  async activatePipeline(actor: Actor, id: string | null) {
    actor.require('settings.edit')
    await this.feature(actor.workspaceId, 'customPipelines')
    await this.store.db.runTransaction(async (tx) => {
      const settings = await this.settings.getInTx(tx, actor.workspaceId)
      let activePipeline: Pipeline | null = null
      if (id) {
        const snap = await tx.get(this.store.doc(actor.workspaceId, 'leadPipelines', id))
        if (!snap.exists) throw notFound('Pipeline')
        activePipeline = { id, name: snap.get('name'), version: snap.get('version'), stages: snap.get('stages') }
      }
      tx.set(this.settings.ref(actor.workspaceId), { ...settings, activePipeline, revision: settings.revision + 1 })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'pipeline.activated', details: { id } })
    })
    return this.pipelines(actor)
  }

  async setPipelineStage(actor: Actor, leadId: string, stageId: string, revision: number) {
    const settings = await this.feature(actor.workspaceId, 'customPipelines')
    const pipeline = settings.activePipeline
    const stage = pipeline?.stages.find((s) => s.id === stageId)
    if (!pipeline || !stage) throw notFound('Pipeline stage')
    await this.store.db.runTransaction(async (tx) => {
      const ctx: DomainContext = { store: this.store, settings, now: this.clock.now() }
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.transition', revision)
      if (stage.canonical !== lead.status) {
        throw new ApiError('INVALID_TRANSITION', `"${stage.label}" reports as ${stage.canonical}. Change the lead's stage first.`)
      }
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'field_updated', `Pipeline stage: ${stage.label}`, { stageId })
      writeLeadUpdate(tx, ctx, lead, {
        pipelineStage: { pipelineId: pipeline.id, version: pipeline.version, stageId, label: stage.label },
      }, actor.origin())
    })
    return this.leads.get(actor, leadId)
  }

  // ─── Fuzzy company matching ─────────────────────────────

  private async similar(actor: Actor, lead: LeadRecord) {
    const prefix = lead.companyKey.slice(0, 2)
    if (prefix.length < 2) return []
    const snap = await this.store.col<Lead>(actor.workspaceId, 'leads')
      .where('companyKey', '>=', prefix).where('companyKey', '<', `${prefix}`).limit(500).get()
    const candidates = snap.docs.map((d) => ({ ...d.data(), id: d.id }))
      .filter((c) => c.id !== lead.id && !c.mergedIntoId && actor.allows('lead.duplicate.review', c))
      .map((c) => ({ candidate: c, ...companySimilarity(lead.companyKey, c.companyKey) }))
      .filter((c) => c.score >= 0.75)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
    const open = []
    for (const item of candidates) {
      const pair = await this.store.doc(actor.workspaceId, 'leadDuplicates', pairKey(lead.id, item.candidate.id)).get()
      if (pair.get('status') !== 'dismissed') open.push({ ...item, pairId: pair.exists ? pair.id : null })
    }
    return open
  }

  async fuzzyMatches(actor: Actor, leadId: string) {
    actor.require('lead.duplicate.review')
    await this.feature(actor.workspaceId, 'fuzzyMatching')
    const lead = await this.leads.load(actor, leadId)
    return {
      items: (await this.similar(actor, lead)).map((i) => ({
        leadId: i.candidate.id, name: i.candidate.name, company: i.candidate.company, similarity: i.score, signals: i.signals, pairId: i.pairId,
      })),
    }
  }

  /** Sends a candidate to the same human review queue as exact matches. */
  async flagFuzzy(actor: Actor, leadId: string, otherId: string) {
    const settings = await this.feature(actor.workspaceId, 'fuzzyMatching')
    const lead = await this.leads.load(actor, leadId)
    actor.authorize('lead.duplicate.review', lead)
    const match = (await this.similar(actor, lead)).find((m) => m.candidate.id === otherId)
    if (!match) throw notFound('Candidate')
    const key = pairKey(leadId, otherId)
    if (!match.pairId) {
      const batch = this.store.db.batch()
      writeDuplicateReviews(batch, { store: this.store, settings, now: this.clock.now() }, actor.workspaceId, leadId,
        [{ id: otherId, matchedOn: ['fuzzy_company'] }], actor.origin())
      batch.set(this.store.doc(actor.workspaceId, 'leadDuplicates', key), { similarity: match.score, signals: match.signals }, { merge: true })
      await batch.commit()
    }
    return { pairId: key }
  }

  // ─── Model-assisted score calibration ───────────────────

  async analyzeCalibration(actor: Actor) {
    actor.require('settings.edit')
    const settings = await this.feature(actor.workspaceId, 'calibration')
    const col = this.store.col<Lead>(actor.workspaceId, 'leads')
    const [won, lost] = await Promise.all([
      col.where('conversionState', '==', 'converted').limit(2000).get(),
      col.where('status', '==', 'lost').limit(2000).get(),
    ])
    const usable = (l: Lead) => !l.isTest && !l.mergedIntoId && l.lossReason !== 'invalid_enquiry'
    const result = calibrate([
      ...won.docs.map((d) => d.data()).filter(usable).map((l) => ({ converted: true, components: l.scoreBreakdown.components })),
      ...lost.docs.map((d) => d.data()).filter(usable).map((l) => ({ converted: false, components: l.scoreBreakdown.components })),
    ], settings.scoring.weights)
    const ref = this.store.col(actor.workspaceId, 'leadCalibrations').doc()
    const record = {
      workspaceId: actor.workspaceId, ...result, current: settings.scoring.weights, basedOnVersion: settings.scoring.version,
      status: result.proposed ? 'pending' : 'insufficient_data', createdBy: actor.uid, createdAt: ts(this.clock.now()),
    }
    await ref.set(record)
    return serialize<any>({ id: ref.id, ...record })
  }

  async calibrations(actor: Actor) {
    actor.require('settings.edit')
    const [snap, settings] = await Promise.all([
      this.store.col(actor.workspaceId, 'leadCalibrations').orderBy('createdAt', 'desc').limit(20).get(), this.settings.get(actor.workspaceId),
    ])
    return {
      items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })),
      scoring: settings.scoring, history: settings.scoringHistory,
    }
  }

  async decideCalibration(actor: Actor, id: string, decision: 'approve' | 'reject') {
    actor.require('settings.edit')
    const settings = await this.feature(actor.workspaceId, 'calibration')
    const ref = this.store.doc(actor.workspaceId, 'leadCalibrations', id)
    const snap = await ref.get()
    if (!snap.exists) throw notFound('Proposal')
    if (snap.get('status') !== 'pending') throw new ApiError('CONFLICT', 'This proposal was already decided.')
    if (decision === 'approve') {
      if (snap.get('basedOnVersion') !== settings.scoring.version) {
        throw new ApiError('STALE_SUGGESTION', 'Score weights changed after this analysis. Run it again.')
      }
      await this.settings.update(actor, { scoring: { ...settings.scoring, weights: snap.get('proposed') } }, settings.revision)
    }
    await ref.update({ status: decision === 'approve' ? 'approved' : 'rejected', decidedBy: actor.uid, decidedAt: ts(this.clock.now()) })
    return this.calibrations(actor)
  }

  /** Rollback restores an earlier configuration as a new version. */
  async rollbackScoring(actor: Actor, version: number) {
    actor.require('settings.edit')
    const settings = await this.settings.get(actor.workspaceId)
    const previous = settings.scoringHistory.find((h) => h.version === version)
    if (!previous) throw notFound('Score version')
    const { replacedAt: _a, replacedBy: _b, ...config } = previous
    await this.settings.update(actor, { scoring: config }, settings.revision)
    return this.calibrations(actor)
  }

  // ─── Scheduled research ─────────────────────────────────

  async schedules(actor: Actor) {
    actor.require('settings.edit')
    const snap = await this.store.col(actor.workspaceId, 'leadResearchSchedules').limit(50).get()
    return { items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })) }
  }

  async createSchedule(actor: Actor, dto: ResearchScheduleDto) {
    actor.require('settings.edit')
    if (actor.role !== 'admin') throw forbidden('Only an admin can approve scheduled research.')
    await this.feature(actor.workspaceId, 'scheduledResearch')
    const ref = this.store.col(actor.workspaceId, 'leadResearchSchedules').doc()
    const now = this.clock.now()
    const batch = this.store.db.batch()
    batch.set(ref, {
      workspaceId: actor.workspaceId, name: dto.name, stage: dto.stage ?? null, source: dto.source ?? null,
      cadenceDays: dto.cadenceDays, maxLeadsPerRun: dto.maxLeadsPerRun, active: true, approvedBy: actor.uid, run: 1,
      lastRunAt: null, lastResult: null, createdAt: ts(now),
    })
    enqueueJob(batch, this.store, actor.workspaceId, 'scheduled_research', { scheduleId: ref.id, run: 1 }, { now, id: `research-${ref.id}-1` })
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'research.schedule_approved', details: { id: ref.id, ...dto } })
    await batch.commit()
    return this.schedules(actor)
  }

  async updateSchedule(actor: Actor, id: string, dto: UpdateResearchScheduleDto) {
    actor.require('settings.edit')
    const ref = this.store.doc(actor.workspaceId, 'leadResearchSchedules', id)
    const snap = await ref.get()
    if (!snap.exists) throw notFound('Schedule')
    const now = this.clock.now()
    const batch = this.store.db.batch()
    const run = (snap.get('run') ?? 1) + 1
    batch.update(ref, { active: dto.active, run })
    if (dto.active) enqueueJob(batch, this.store, actor.workspaceId, 'scheduled_research', { scheduleId: id, run }, { now, id: `research-${id}-${run}` })
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'research.schedule_updated', details: { id, active: dto.active } })
    await batch.commit()
    return this.schedules(actor)
  }

  async runSchedule(workspaceId: string, scheduleId: string, run: number) {
    const ref = this.store.doc(workspaceId, 'leadResearchSchedules', scheduleId)
    const snap = await ref.get()
    if (!snap.exists || !snap.get('active') || snap.get('run') !== run) return
    const settings = await this.settings.get(workspaceId)
    if (!settings.features.scheduledResearch || !settings.ai.enabled) return
    const actor = await this.members.actorFor(workspaceId, { uid: snap.get('approvedBy'), email: '', name: 'Scheduled research' })
    const now = this.clock.now()
    let done = 0
    let failed = 0
    if (actor?.role === 'admin') {
      let q: FirebaseFirestore.Query = this.store.col(workspaceId, 'leads').where('archived', '==', false).where('isOpen', '==', true)
      if (snap.get('stage')) q = q.where('status', '==', snap.get('stage'))
      if (snap.get('source')) q = q.where('source', '==', snap.get('source'))
      const candidates = await q.limit(200).get()
      const cutoff = now.getTime() - snap.get('cadenceDays') * DAY
      for (const doc of candidates.docs) {
        if (done + failed >= snap.get('maxLeadsPerRun')) break
        const previous = await this.store.col(workspaceId, 'leadResearch').where('leadId', '==', doc.id).limit(20).get()
        if (previous.docs.some((r) => r.get('createdAt').toMillis() > cutoff)) continue
        try {
          await this.research.research(actor, doc.id)
          done++
        } catch (error) {
          if (error instanceof ApiError && error.code === 'RATE_LIMITED') break
          failed++
          log('warn', 'scheduled_research_failed', { leadId: doc.id, error: describeError(error) })
        }
      }
    }
    const nextRun = run + 1
    const batch = this.store.db.batch()
    batch.update(ref, { run: nextRun, lastRunAt: ts(now), lastResult: { researched: done, failed } })
    enqueueJob(batch, this.store, workspaceId, 'scheduled_research', { scheduleId, run: nextRun },
      { now, dueAt: new Date(now.getTime() + snap.get('cadenceDays') * DAY), id: `research-${scheduleId}-${nextRun}` })
    await batch.commit()
  }

  async reviewQueue(actor: Actor) {
    actor.require('research.review')
    const snap = await this.store.col(actor.workspaceId, 'leadResearch').orderBy('createdAt', 'desc').limit(100).get()
    const pending = snap.docs.filter((d) => (d.get('fields') ?? []).some((f: any) => f.status === 'found' && !f.decision))
    if (!pending.length) return { items: [] }
    const leadSnaps = await this.store.db.getAll(...pending.map((d) => this.store.doc(actor.workspaceId, 'leads', d.get('leadId'))))
    return {
      items: pending.flatMap((d, i) => {
        const lead = leadSnaps[i].data() as Lead | undefined
        if (!lead || lead.archived || !actor.allows('research.review', lead)) return []
        return [serialize<any>({ researchId: d.id, leadId: d.get('leadId'), company: lead.company, createdAt: d.get('createdAt'),
          pendingFields: (d.get('fields') as any[]).filter((f) => f.status === 'found' && !f.decision).length })]
      }),
    }
  }

  // ─── Landing-page builder ───────────────────────────────

  async landingPages(actor: Actor) {
    actor.require('intake.manage')
    const snap = await this.store.col(actor.workspaceId, 'leadLandingPages').limit(50).get()
    return { items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })) }
  }

  private content(dto: LandingPageDto) {
    return { title: dto.title, headline: dto.headline, body: dto.body, buttonLabel: dto.buttonLabel || 'Send enquiry' }
  }

  async createLandingPage(actor: Actor, dto: LandingPageDto) {
    actor.require('intake.manage')
    await this.feature(actor.workspaceId, 'landingPages')
    const ref = this.store.col(actor.workspaceId, 'leadLandingPages').doc()
    const publicId = randomUUID().replace(/-/g, '')
    const form = await this.intake.createForm(actor, {
      name: `Landing page: ${dto.title}`.slice(0, 100), mode: 'public', source: 'website', sourceDetail: `landing:${ref.id}`,
      campaignId: dto.campaignId, consentText: dto.consentText, requireConsent: Boolean(dto.consentText),
    }, ref.id)
    await this.store.global('leadIntakeForms').doc(form.id).update({ enabled: false })
    await ref.set({
      workspaceId: actor.workspaceId, ...this.content(dto), consentText: dto.consentText ?? null, campaignId: dto.campaignId ?? null,
      formId: form.id, publicId, status: 'draft', published: null, createdBy: actor.uid, updatedAt: ts(this.clock.now()),
    })
    return this.landingPages(actor)
  }

  private async page(actor: Actor, id: string) {
    actor.require('intake.manage')
    const snap = await this.store.doc(actor.workspaceId, 'leadLandingPages', id).get()
    if (!snap.exists) throw notFound('Landing page')
    return snap
  }

  /** Edits stay in the draft until published again. */
  async updateLandingPage(actor: Actor, id: string, dto: LandingPageDto) {
    const snap = await this.page(actor, id)
    await snap.ref.update({ ...this.content(dto), consentText: dto.consentText ?? null, campaignId: dto.campaignId ?? null, updatedAt: ts(this.clock.now()) })
    return this.landingPages(actor)
  }

  async publishLandingPage(actor: Actor, id: string, publish: boolean) {
    const snap = await this.page(actor, id)
    if (publish) await this.feature(actor.workspaceId, 'landingPages')
    const data = snap.data()!
    const published = {
      title: data.title, headline: data.headline, body: data.body, buttonLabel: data.buttonLabel, consentText: data.consentText,
    }
    const batch = this.store.db.batch()
    const publicRef = this.store.global('leadPublicPages').doc(data.publicId)
    const formRef = this.store.global('leadIntakeForms').doc(data.formId)
    if (publish) {
      batch.set(publicRef, { workspaceId: actor.workspaceId, formId: data.formId, ...published })
      batch.update(formRef, { enabled: true, campaignId: data.campaignId, consentText: data.consentText, requireConsent: Boolean(data.consentText) })
    } else {
      batch.delete(publicRef)
      batch.update(formRef, { enabled: false })
    }
    batch.update(snap.ref, { status: publish ? 'published' : 'disabled', published: publish ? published : data.published, updatedAt: ts(this.clock.now()) })
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: publish ? 'landing_page.published' : 'landing_page.disabled', details: { id } })
    await batch.commit()
    return this.landingPages(actor)
  }

  async publicPage(publicId: string) {
    const snap = await this.store.global('leadPublicPages').doc(safeId(publicId)).get()
    if (!snap.exists) throw notFound('Page')
    const { workspaceId: _workspaceId, ...content } = snap.data()!
    return content
  }

  // ─── Multi-touch attribution ────────────────────────────

  async attribution(actor: Actor, model: string, from?: string, to?: string) {
    actor.require('reports.read')
    await this.feature(actor.workspaceId, 'multiTouchAttribution')
    if (!ATTRIBUTION_MODELS.includes(model as AttributionModel)) throw invalid('Unknown attribution model.')
    const end = to ? parseDate(to, 'to', invalid) : this.clock.now()
    const start = from ? parseDate(from, 'from', invalid) : new Date(end.getTime() - 90 * DAY)
    const snap = await this.store.col<Lead>(actor.workspaceId, 'leads')
      .where('convertedAt', '>=', ts(start)).where('convertedAt', '<', ts(end)).limit(2000).get()
    const converted = snap.docs.map((d) => ({ ...d.data(), id: d.id }))
      .filter((l) => !l.isTest && !l.mergedIntoId && actor.allows('reports.read', l))
    const credit = new Map<string, number>()
    for (const lead of converted) {
      const touches = (await this.store.col(actor.workspaceId, 'leadTouches').where('leadId', '==', lead.id).orderBy('occurredAt', 'asc').limit(100).get())
        .docs.map((d) => d.data()).filter((t) => t.occurredAt.toMillis() <= lead.convertedAt!.toMillis())
      // A lead with no recorded touch credits its original source.
      const ordered = touches.length ? touches : [{ source: lead.source, campaignId: lead.campaignId }]
      const shares = allocateCredit(model as AttributionModel, ordered.length)
      ordered.forEach((t, i) => {
        const key = JSON.stringify([t.source, t.campaignId ?? null])
        credit.set(key, (credit.get(key) ?? 0) + shares[i])
      })
    }
    const totalUnits = [...credit.values()].reduce((a, b) => a + b, 0)
    return {
      model, modelVersion: 1, from: start.toISOString(), to: end.toISOString(),
      conversions: converted.length,
      creditedConversions: totalUnits / CREDIT_UNITS,
      reconciled: totalUnits === converted.length * CREDIT_UNITS,
      rows: [...credit].map(([key, units]) => {
        const [source, campaignId] = JSON.parse(key)
        return { source, campaignId, conversions: Math.round(units / 1000) / 1000 }
      }).sort((a, b) => b.conversions - a.conversions),
    }
  }
}
