import { Injectable } from '@nestjs/common'
import { Query, Transaction } from 'firebase-admin/firestore'
import { AuditService } from '../audit/audit.service'
import { dayBounds } from '../common/calendar'
import { Clock } from '../common/clock'
import { ApiError, forbidden, invalid, notFound } from '../common/errors'
import { sha256, stableId } from '../common/hash'
import { normalizeEmail, normalizePhone, normalizeText, SEARCH_PREFIX_MAX } from '../common/normalize'
import { DEFAULT_PAGE_SIZE, Page, pageQueries, SortSpec } from '../common/pagination'
import { provided } from '../common/partial'
import { parseDate, serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import { emitEvent, enqueueJob } from '../jobs/enqueue'
import type { Actor, ActivityActor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import type { LeadSettings } from '../settings/settings.types'
import { MembershipService } from '../workspace/membership.service'
import {
  ArchiveLeadDto, AssignLeadDto, ChangeStatusDto, ConsentDto, CreateLeadDto, LeadFilterDto, NewFollowUpDto,
  ReopenLeadDto, StageEvidenceDto, TouchDto, UpdateLeadDto,
} from './lead.dto'
import {
  assertNotArchived, assertRevision, assertWritable, cancelFollowUps, consentSummary, contactEffects, createFollowUp,
  derivedKeys, DomainContext, DuplicateCandidate, emptyConsent, findDuplicatesInTx, firstResponseDue,
  nextFollowUp, readLead, readLeadForWrite, readPendingFollowUps, scheduleFollowUpJobs, scheduleInactivity, scoreChanges,
  writeActivity, writeAssignment, writeDuplicateReviews, writeLeadUpdate, writeMatchKeys,
} from './lead-domain'
import { EventOrigin, IntentSignal, isOpenStage, Lead, LeadRecord, LeadStage } from './lead.types'
import { allowedTargets, assertStageRequirements, assertTransition, REOPEN_TARGETS } from './stages'

export interface CreateLeadCommand {
  workspaceId: string
  data: Omit<CreateLeadDto, 'acknowledgeDuplicates' | 'assignedTo' | 'status'>
  ownerId: string | null
  createdBy: string
  activityActor: ActivityActor
  origin: EventOrigin
  /** "require" stops with DUPLICATE_REVIEW_REQUIRED; "flag" creates and queues a review. */
  duplicatePolicy: 'require' | 'flag'
  acknowledged?: boolean
  viewer?: Actor
  leadId?: string
  intake?: { formId: string; submissionId: string } | null
  importId?: string | null
  intakeConsent?: { channel: 'email' | 'phone' | 'whatsapp'; source: string }[]
  utm?: Record<string, string>
}

export function redactedCandidates(candidates: DuplicateCandidate[], viewer: Actor | undefined) {
  const visible = candidates.filter((c) => viewer?.allows('lead.read', c.lead))
  return {
    candidates: visible.map((c) => ({
      id: c.lead.id, name: c.lead.name, company: c.lead.company, status: c.lead.status, matchedOn: c.matchedOn,
    })),
    hiddenCount: candidates.length - visible.length,
  }
}

@Injectable()
export class LeadsService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private async context(workspaceId: string): Promise<DomainContext> {
    return { store: this.store, settings: await this.settings.get(workspaceId), now: this.clock.now() }
  }

  view(lead: LeadRecord, actor: Actor, settings: LeadSettings) {
    const { searchPrefixes, nameKey, companyKey, emailKey, phoneKey, ...rest } = lead
    void searchPrefixes; void nameKey; void companyKey; void emailKey; void phoneKey
    const open = isOpenStage(lead.status)
    const can = (p: Parameters<Actor['allows']>[0]) => !lead.mergedIntoId && actor.allows(p, lead)
    const claimable = !lead.assignedTo && !lead.archived && !lead.mergedIntoId && actor.can('lead.claim') && actor.can('queue.view')
    return {
      ...serialize<Record<string, any>>(rest),
      needsNextAction: open && !lead.archived && !lead.nextFollowUpAt && !lead.noFollowUpReason,
      overdue: Boolean(lead.nextFollowUpAt && lead.nextFollowUpAt.toDate() < this.clock.now() && !lead.archived),
      allowedStatuses: can('lead.transition') && !lead.archived ? allowedTargets(lead.status, actor.allows('lead.transition.skip', lead)) : [],
      reopenStatuses: can('lead.transition') && !lead.archived && lead.status === 'lost' ? REOPEN_TARGETS : [],
      actions: {
        edit: can('lead.edit') && !lead.archived,
        archive: can('lead.archive'),
        assign: !lead.mergedIntoId && !lead.archived && actor.can('lead.assign')
          && (lead.assignedTo ? actor.allows('lead.assign', lead) : actor.can('queue.view')),
        claim: claimable,
        activity: can('lead.activity') && !lead.archived,
        followUp: can('lead.followup') && !lead.archived,
        convert: can('lead.convert') && !lead.convertedClientId && !lead.archived,
        requestConversion: can('lead.convert.request') && !lead.convertedClientId && !lead.archived && !actor.allows('lead.convert', lead),
        research: can('research.run') && !lead.archived && settings.ai.enabled,
        reviewResearch: can('research.review') && !lead.archived,
        draft: can('draft.create') && !lead.archived,
        approveDraft: can('draft.approve') && !lead.archived,
        sendDraft: can('draft.send') && !lead.archived,
        enroll: can('sequence.enroll') && !lead.archived && settings.features.sequences,
      },
    }
  }

  /** Reads one record, hiding anything outside the caller's scope. */
  async load(actor: Actor, leadId: string): Promise<LeadRecord> {
    const snap = await this.store.doc<Lead>(actor.workspaceId, 'leads', leadId).get()
    const data = snap.data()
    if (!data || data.workspaceId !== actor.workspaceId) throw notFound('Lead')
    const lead = { id: snap.id, ...data }
    actor.authorize('lead.read', lead)
    return lead
  }

  async get(actor: Actor, leadId: string) {
    const lead = await this.load(actor, leadId)
    const settings = await this.settings.get(actor.workspaceId)
    return this.view(lead, actor, settings)
  }

  // ─── Listing ────────────────────────────────────────────

  /**
   * Builds queries already restricted to the caller's scope, before pagination or
   * aggregation. Several disjoint queries are returned when a scope spans more
   * owners than one "in" clause allows.
   */
  scopedQueries(actor: Actor, filter: LeadFilterDto, settings: LeadSettings): { queries: Query[]; sort: SortSpec } {
    actor.require('lead.read')
    let sort: SortSpec = {
      field: filter.sort ?? 'updatedAt',
      direction: filter.order ?? (filter.sort === 'nextFollowUpAt' ? 'asc' : 'desc'),
    }
    let base: Query = this.store.col(actor.workspaceId, 'leads').where('archived', '==', filter.archived === 'true')
    if (filter.status === 'open') base = base.where('isOpen', '==', true)
    else if (filter.status) base = base.where('status', '==', filter.status)
    if (filter.source) base = base.where('source', '==', filter.source)
    if (filter.priority) base = base.where('priority', '==', filter.priority)

    if (filter.search) {
      const text = filter.search.trim()
      if (text.includes('@')) {
        base = base.where('emailKey', '==', normalizeEmail(text) ?? '\u0000no-match')
      } else if (/^\+?[\d\s().-]{7,}$/.test(text)) {
        base = base.where('phoneKey', '==', normalizePhone(text, settings.defaultCountryCode) ?? '\u0000no-match')
      } else {
        const term = normalizeText(text).slice(0, SEARCH_PREFIX_MAX).trimEnd()
        if (term) base = base.where('searchPrefixes', 'array-contains', term)
      }
    }

    if (filter.due) {
      const now = this.clock.now()
      if (filter.due === 'none') {
        base = base.where('nextFollowUpAt', '==', null)
        if (sort.field === 'nextFollowUpAt') sort = { field: 'updatedAt', direction: 'desc' }
      } else {
        // Firestore requires the range field to be the first sort field.
        sort = { field: 'nextFollowUpAt', direction: filter.sort === 'nextFollowUpAt' && filter.order ? filter.order : 'asc' }
        if (filter.due === 'overdue') {
          base = base.where('nextFollowUpAt', '<', ts(now))
        } else {
          const { start, end } = dayBounds(now, settings.calendar.timezone)
          const to = filter.due === 'today' ? end : new Date(start.getTime() + 7 * 86_400_000)
          base = base.where('nextFollowUpAt', '>=', ts(start)).where('nextFollowUpAt', '<', ts(to))
        }
      }
    }

    const scope = actor.scope('lead.read')
    const owner = filter.owner === 'me' ? actor.uid : filter.owner
    if (scope === 'workspace') {
      if (owner === 'unassigned') return { queries: [base.where('assignedTo', '==', null)], sort }
      return { queries: [owner ? base.where('assignedTo', '==', owner) : base], sort }
    }

    const allowed = scope === 'team' ? actor.teamMemberIds : [actor.uid]
    const seesQueue = actor.can('queue.view')
    if (owner === 'unassigned') {
      return { queries: seesQueue ? [base.where('assignedTo', '==', null)] : [], sort }
    }
    if (owner) {
      return { queries: allowed.includes(owner) ? [base.where('assignedTo', '==', owner)] : [], sort }
    }
    const queries: Query[] = []
    for (let i = 0; i < allowed.length; i += 30) {
      const chunk = allowed.slice(i, i + 30)
      queries.push(chunk.length === 1 ? base.where('assignedTo', '==', chunk[0]) : base.where('assignedTo', 'in', chunk))
    }
    if (seesQueue) queries.push(base.where('assignedTo', '==', null))
    return { queries, sort }
  }

  async list(actor: Actor, filter: LeadFilterDto): Promise<Page<unknown>> {
    const settings = await this.settings.get(actor.workspaceId)
    const { queries, sort } = this.scopedQueries(actor, filter, settings)
    const page = await pageQueries(queries, sort, filter.cursor, filter.pageSize ?? DEFAULT_PAGE_SIZE)
    const items = page.items
      .map((d) => ({ id: d.id, ...(d.data() as Lead) }))
      // Defence in depth: never return a record the policy would hide.
      .filter((lead) => actor.allows('lead.read', lead))
      .map((lead) => this.view(lead, actor, settings))
    return { ...page, items }
  }

  // ─── Creation ───────────────────────────────────────────

  async create(actor: Actor, dto: CreateLeadDto) {
    actor.require('lead.create')
    const { acknowledgeDuplicates, assignedTo, status: _status, ...data } = dto
    const ownerId = await this.initialOwner(actor, assignedTo)
    await this.assertKnownSource(actor.workspaceId, data.source ?? 'manual')
    const result = await this.createRecord({
      workspaceId: actor.workspaceId,
      data,
      ownerId,
      createdBy: actor.uid,
      activityActor: actor.activityActor(),
      origin: actor.origin(),
      duplicatePolicy: 'require',
      acknowledged: acknowledgeDuplicates,
      viewer: actor,
    })
    const settings = await this.settings.get(actor.workspaceId)
    return {
      lead: this.view(result.lead, actor, settings),
      duplicates: redactedCandidates(result.duplicates, actor),
    }
  }

  async assertKnownSource(workspaceId: string, source: string) {
    const sources = await this.settings.sources(workspaceId)
    if (!sources.some((s) => s.id === source && s.active)) {
      throw invalid('Unknown or inactive lead source.', { source: 'Choose a configured source.' })
    }
  }

  private async initialOwner(actor: Actor, requested: string | null | undefined): Promise<string | null> {
    // Own-scope users keep what they create unless they explicitly leave it in the queue.
    if (requested === undefined) return actor.scope('lead.create') === 'workspace' ? null : actor.uid
    if (requested === null || requested === '') {
      if (actor.scope('lead.create') !== 'workspace' && !actor.can('queue.view')) {
        throw forbidden('You cannot place leads in the unassigned queue.')
      }
      return null
    }
    if (requested !== actor.uid) {
      actor.require('lead.assign')
      if (actor.scope('lead.assign') === 'team' && !actor.teamMemberIds.includes(requested)) {
        throw forbidden('You can only assign leads within your team.')
      }
    }
    await this.assertEligibleOwner(actor.workspaceId, requested)
    return requested
  }

  async assertEligibleOwner(workspaceId: string, uid: string) {
    const eligible = await this.members.eligibleOwners(workspaceId)
    if (!eligible.some((m) => m.uid === uid)) {
      throw invalid('That person cannot own leads in this workspace.', { assignedTo: 'Choose an eligible owner.' })
    }
  }

  /** Single creation path for manual entry, website intake and CSV import. */
  async createRecord(command: CreateLeadCommand): Promise<{ lead: LeadRecord; duplicates: DuplicateCandidate[]; existed: boolean }> {
    const { workspaceId, data } = command
    const ref = command.leadId
      ? this.store.doc<Lead>(workspaceId, 'leads', command.leadId)
      : (this.store.col(workspaceId, 'leads').doc() as FirebaseFirestore.DocumentReference<Lead>)

    return this.store.db.runTransaction(async (tx) => {
      const ctx: DomainContext = { store: this.store, settings: await this.settings.getInTx(tx, workspaceId), now: this.clock.now() }
      if (command.leadId) {
        const existing = await tx.get(ref)
        if (existing.exists) {
          return { lead: { id: ref.id, ...existing.data()! }, duplicates: [], existed: true }
        }
      }
      const keys = derivedKeys(
        { name: data.name, company: data.company, email: data.email ?? null, phone: data.phone ?? null },
        ctx.settings.defaultCountryCode,
      )
      const duplicates = await findDuplicatesInTx(tx, this.store, workspaceId, keys)
      if (duplicates.length && command.duplicatePolicy === 'require' && !command.acknowledged) {
        throw new ApiError('DUPLICATE_REVIEW_REQUIRED', 'Possible duplicates exist. Review them before creating this lead.',
          redactedCandidates(duplicates, command.viewer))
      }

      // Suppression is keyed by contact, so an opt-out also applies to later records.
      const suppressed: ('email' | 'phone' | 'whatsapp')[] = []
      for (const [channel, key] of [['email', keys.emailKey], ['phone', keys.phoneKey], ['whatsapp', keys.phoneKey]] as const) {
        if (!key) continue
        const snap = await tx.get(this.store.doc(workspaceId, 'leadSuppression', stableId(channel, key)))
        if (snap.exists) suppressed.push(channel)
      }
      const consent = emptyConsent()
      for (const grant of command.intakeConsent ?? []) {
        consent[grant.channel] = { status: 'granted', source: grant.source, updatedAt: ts(ctx.now) }
      }
      for (const channel of suppressed) {
        consent[channel] = { status: 'opted_out', source: 'suppression_list', updatedAt: ts(ctx.now) }
      }

      const intentSignals = new Set<IntentSignal>(data.intentSignals ?? [])
      const formCompletions = command.intake ? 1 : 0
      const noteQualification = data.qualification ?? {}
      const base: Lead = {
        workspaceId,
        name: data.name,
        company: data.company,
        contactRole: data.contactRole ?? null,
        email: data.email ? data.email.trim().toLowerCase() : null,
        phone: data.phone ?? null,
        website: data.website ?? null,
        industry: data.industry ?? null,
        region: data.region ?? null,
        serviceInterest: data.serviceInterest ?? null,
        source: data.source ?? 'manual',
        sourceDetail: data.sourceDetail ?? null,
        campaignId: data.campaignId ?? null,
        status: 'new',
        isOpen: true,
        priority: data.priority ?? 'medium',
        score: 0,
        scoreVersion: '',
        scoreBreakdown: undefined as never,
        estimatedValue: data.estimatedValue ?? null,
        currency: data.estimatedValue != null ? data.currency ?? 'INR' : data.currency ?? null,
        assignedTo: command.ownerId,
        nextFollowUpAt: null,
        primaryFollowUpId: null,
        lastContactedAt: null,
        firstResponseAt: null,
        lastAnsweredCallAt: null,
        lastCustomerReplyAt: null,
        lastActivityAt: ts(ctx.now),
        firstResponseDueAt: ts(firstResponseDue(ctx.now, ctx.settings)),
        slaBreachedAt: null,
        engagement: { replies: 0, meetings: 0, formCompletions, interactions: formCompletions },
        intentSignals: [...intentSignals],
        consent,
        consentStatus: consentSummary(consent, data.preferredChannel ?? null),
        preferredChannel: data.preferredChannel ?? null,
        notes: data.notes ?? null,
        qualification: { ...noteQualification },
        proposal: null,
        negotiation: null,
        noFollowUpReason: data.noFollowUpReason ?? null,
        lossReason: null,
        lossNote: null,
        stagesEntered: { new: ts(ctx.now) },
        stageEnteredAt: ts(ctx.now),
        convertedClientId: null,
        convertedAt: null,
        conversionState: 'none',
        conversionRequest: null,
        archived: false,
        archivedAt: null,
        archivedBy: null,
        archiveReason: null,
        mergedIntoId: null,
        isTest: data.isTest ?? false,
        ...keys,
        intake: command.intake ?? null,
        importId: command.importId ?? null,
        revision: 1,
        createdBy: command.createdBy,
        createdAt: ts(ctx.now),
        updatedAt: ts(ctx.now),
      }
      const scored = scoreChanges(0, base, ctx.settings)
      const lead: Lead = { ...base, ...scored.changes }

      tx.create(ref, lead)
      writeActivity(tx, ctx, workspaceId, ref.id, command.activityActor, 'created', `Lead captured from ${lead.source}`,
        { source: lead.source, campaignId: lead.campaignId })
      if (command.intake) {
        writeActivity(tx, ctx, workspaceId, ref.id, command.activityActor, 'intake', 'Intake form submitted', { formId: command.intake.formId })
      }
      tx.set(this.store.col(workspaceId, 'leadTouches').doc(), {
        workspaceId, leadId: ref.id, source: lead.source, sourceDetail: lead.sourceDetail, campaignId: lead.campaignId,
        utm: command.utm ?? {}, occurredAt: ts(ctx.now), createdAt: ts(ctx.now),
      })
      writeMatchKeys(tx, this.store, workspaceId, ref.id, { emailKey: null, phoneKey: null }, lead)
      emitEvent(tx, this.store, workspaceId, {
        id: `created-${ref.id}`, type: 'lead.created', leadId: ref.id, origin: command.origin,
        after: { source: lead.source, status: lead.status, assignedTo: lead.assignedTo },
      }, ctx.now)
      if (lead.assignedTo) {
        writeActivity(tx, ctx, workspaceId, ref.id, command.activityActor, 'assigned', 'Owner assigned', { from: null, to: lead.assignedTo })
        if (lead.assignedTo !== command.createdBy) {
          emitEvent(tx, this.store, workspaceId, {
            type: 'lead.assigned', leadId: ref.id, origin: command.origin,
            before: { assignedTo: null }, after: { assignedTo: lead.assignedTo },
          }, ctx.now)
        }
      }
      if (scored.crossed) {
        emitEvent(tx, this.store, workspaceId, {
          type: 'lead.score_threshold_crossed', leadId: ref.id, origin: command.origin,
          before: { score: 0 }, after: { score: lead.score },
        }, ctx.now)
      }
      writeDuplicateReviews(tx, ctx, workspaceId, ref.id,
        duplicates.map((d) => ({ id: d.lead.id, matchedOn: d.matchedOn })), command.origin)
      enqueueJob(tx, this.store, workspaceId, 'sla_check', { leadId: ref.id },
        { now: ctx.now, dueAt: lead.firstResponseDueAt!.toDate(), id: `sla-${ref.id}` })
      scheduleInactivity(tx, ctx, workspaceId, ref.id, ctx.now)
      this.audit.record(tx, workspaceId, command.activityActor, {
        action: 'lead.created', leadId: ref.id, details: { source: lead.source, assignedTo: lead.assignedTo },
      })
      return { lead: { id: ref.id, ...lead }, duplicates, existed: false }
    })
  }

  // ─── Changes ────────────────────────────────────────────

  async update(actor: Actor, leadId: string, dto: UpdateLeadDto) {
    const { revision, qualification, ...fields } = dto
    // Omitted leaves a value alone; these cannot be cleared with null.
    for (const key of ['name', 'company', 'priority', 'intentSignals', 'isTest'] as const) {
      if ((fields[key] as unknown) === null) throw invalid(`${key} cannot be cleared.`, { [key]: 'A value is required.' })
    }
    const settings = await this.settings.get(actor.workspaceId)
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.edit', revision)
      assertNotArchived(lead)
      if (fields.isTest !== undefined && actor.role !== 'admin' && fields.isTest !== lead.isTest) {
        throw forbidden('Only an admin can mark a lead as a test record.')
      }
      const changes: Partial<Lead> = {}
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue
        if (JSON.stringify((lead as any)[key]) !== JSON.stringify(value)) (changes as any)[key] = value
      }
      if (typeof changes.email === 'string') changes.email = changes.email.toLowerCase()
      if (qualification) {
        const merged = { ...lead.qualification, ...provided(qualification) }
        if (JSON.stringify(merged) !== JSON.stringify(lead.qualification)) changes.qualification = merged
      }
      const changedFields = Object.keys(changes)
      if (!changedFields.length) return lead

      let duplicates: DuplicateCandidate[] = []
      const identityChanged = ['name', 'company', 'email', 'phone'].some((f) => f in changes)
      if (identityChanged) {
        const keys = derivedKeys({
          name: changes.name ?? lead.name,
          company: changes.company ?? lead.company,
          email: 'email' in changes ? changes.email! : lead.email,
          phone: 'phone' in changes ? changes.phone! : lead.phone,
        }, ctx.settings.defaultCountryCode)
        Object.assign(changes, keys)
        if (keys.emailKey !== lead.emailKey || keys.phoneKey !== lead.phoneKey) {
          const newKeys = {
            emailKey: keys.emailKey !== lead.emailKey ? keys.emailKey : null,
            phoneKey: keys.phoneKey !== lead.phoneKey ? keys.phoneKey : null,
          }
          duplicates = await findDuplicatesInTx(tx, this.store, actor.workspaceId, newKeys, leadId)
          // A suppressed contact stays opted out when it is added to another lead.
          const consent = { ...lead.consent }
          let consentChanged = false
          for (const [channel, key] of [['email', newKeys.emailKey], ['phone', newKeys.phoneKey], ['whatsapp', newKeys.phoneKey]] as const) {
            if (!key) continue
            const suppressed = await tx.get(this.store.doc(actor.workspaceId, 'leadSuppression', stableId(channel, key)))
            if (suppressed.exists) {
              consent[channel] = { status: 'opted_out', source: 'suppression_list', updatedAt: ts(ctx.now) }
              consentChanged = true
            } else if (consent[channel].status === 'granted') {
              // Permission was given for the old address or number.
              consent[channel] = { status: 'unknown', source: 'contact_changed', updatedAt: ts(ctx.now) }
              consentChanged = true
            }
          }
          if (consentChanged) changes.consent = consent
        }
      }
      if ('preferredChannel' in changes || changes.consent) {
        changes.consentStatus = consentSummary(changes.consent ?? lead.consent, 'preferredChannel' in changes ? changes.preferredChannel! : lead.preferredChannel)
      }
      changes.lastActivityAt = ts(ctx.now)

      writeMatchKeys(tx, this.store, actor.workspaceId, leadId, lead, { ...lead, ...changes })
      writeDuplicateReviews(tx, ctx, actor.workspaceId, leadId,
        duplicates.map((d) => ({ id: d.lead.id, matchedOn: d.matchedOn })), actor.origin())
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'field_updated',
        `Updated ${changedFields.join(', ')}`, { fields: changedFields })
      scheduleInactivity(tx, ctx, actor.workspaceId, leadId, ctx.now)
      return writeLeadUpdate(tx, ctx, lead, changes, actor.origin())
    })
    return this.view(updated, actor, settings)
  }

  async assign(actor: Actor, leadId: string, dto: AssignLeadDto) {
    actor.require('lead.assign')
    if (dto.assigneeId) await this.assertEligibleOwner(actor.workspaceId, dto.assigneeId)
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLead(tx, this.store, actor.workspaceId, leadId)
      if (lead.assignedTo) actor.authorize('lead.assign', lead)
      else if (!actor.can('queue.view')) throw notFound('Lead')
      assertWritable(lead)
      assertNotArchived(lead)
      assertRevision(lead, dto.revision)
      if (dto.assigneeId && actor.scope('lead.assign') === 'team' && !actor.teamMemberIds.includes(dto.assigneeId)) {
        throw forbidden('You can only assign leads within your team.')
      }
      if (dto.assigneeId === lead.assignedTo) return lead
      const pending = await readPendingFollowUps(tx, this.store, actor.workspaceId, leadId)
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
        action: 'lead.assigned', leadId, details: { from: lead.assignedTo, to: dto.assigneeId, reason: dto.reason ?? null },
      })
      return writeAssignment(tx, ctx, lead, dto.assigneeId, pending, actor.activityActor(), actor.origin(), { reason: dto.reason })
    })
    const settings = await this.settings.get(actor.workspaceId)
    // The caller may lose access after handing the lead to someone else.
    return actor.allows('lead.read', updated) ? this.view(updated, actor, settings) : { id: leadId, assignedTo: updated.assignedTo, accessRemoved: true }
  }

  /** Transactional claim from the unassigned queue: exactly one claimer wins. */
  async claim(actor: Actor, leadId: string) {
    actor.require('lead.claim')
    actor.require('queue.view')
    await this.assertEligibleOwner(actor.workspaceId, actor.uid)
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLead(tx, this.store, actor.workspaceId, leadId)
      if (lead.assignedTo === actor.uid) return lead
      if (lead.assignedTo) {
        if (!actor.allows('lead.read', lead)) throw new ApiError('CONFLICT', 'This lead has already been claimed.')
        throw new ApiError('CONFLICT', 'This lead already has an owner.')
      }
      assertWritable(lead)
      assertNotArchived(lead)
      const pending = await readPendingFollowUps(tx, this.store, actor.workspaceId, leadId)
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.claimed', leadId })
      return writeAssignment(tx, ctx, lead, actor.uid, pending, actor.activityActor(), actor.origin(), { type: 'claimed' })
    })
    return this.view(updated, actor, await this.settings.get(actor.workspaceId))
  }

  async changeStatus(actor: Actor, leadId: string, dto: ChangeStatusDto) {
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.transition', dto.revision)
      assertNotArchived(lead)
      const { skipped } = assertTransition(lead.status, dto.status, actor.allows('lead.transition.skip', lead))
      return this.applyStage(tx, ctx, actor, lead, dto.status, dto, { reason: dto.reason, skipped, type: 'stage_changed' })
    })
    return this.view(updated, actor, await this.settings.get(actor.workspaceId))
  }

  async reopen(actor: Actor, leadId: string, dto: ReopenLeadDto) {
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.transition', dto.revision)
      assertNotArchived(lead)
      if (lead.status !== 'lost') throw new ApiError('INVALID_TRANSITION', 'Only a lost lead can be reopened.')
      if (!REOPEN_TARGETS.includes(dto.status)) throw new ApiError('INVALID_TRANSITION', 'Choose a stage a lead can be reopened into.')
      return this.applyStage(tx, ctx, actor, lead, dto.status, dto, { reason: dto.reason, skipped: false, type: 'reopened' })
    })
    return this.view(updated, actor, await this.settings.get(actor.workspaceId))
  }

  private newFollowUpInput(actor: Actor, lead: LeadRecord, input: NewFollowUpDto) {
    actor.authorize('lead.followup', lead)
    return {
      type: input.type, title: input.title, notes: input.notes ?? null,
      dueAt: parseDate(input.dueAt, 'followUp.dueAt', invalid),
      ownerId: lead.assignedTo ?? actor.uid,
    }
  }

  private async applyStage(
    tx: Transaction,
    ctx: DomainContext,
    actor: Actor,
    lead: LeadRecord,
    to: LeadStage,
    evidence: StageEvidenceDto,
    options: { reason?: string; skipped: boolean; type: 'stage_changed' | 'reopened' },
  ): Promise<LeadRecord> {
    const pending = await readPendingFollowUps(tx, this.store, lead.workspaceId, lead.id)
    const qualification = { ...lead.qualification, ...provided(evidence.qualification) }
    // Omitted keeps the recorded value; null or empty clears it.
    const kept = (value: string | undefined, previous: string | null | undefined) =>
      value === undefined ? previous ?? null : value || null
    const proposal = evidence.proposal
      ? { summary: evidence.proposal.summary, decisionDate: kept(evidence.proposal.decisionDate, lead.proposal?.decisionDate) }
      : lead.proposal
    const negotiation = evidence.negotiation
      ? {
        objections: evidence.negotiation.objections,
        decisionDate: kept(evidence.negotiation.decisionDate, lead.negotiation?.decisionDate),
        commitment: kept(evidence.negotiation.commitment, lead.negotiation?.commitment),
      }
      : lead.negotiation
    const followUpInput = evidence.followUp ? this.newFollowUpInput(actor, lead, evidence.followUp) : null

    assertStageRequirements(to, {
      hasContactAttempt: Boolean(lead.firstResponseAt || evidence.contactAttempt),
      hasNextAction: pending.length > 0 || Boolean(followUpInput),
      noFollowUpReason: evidence.noFollowUpReason,
      qualification,
      proposal,
      negotiation,
      lossReason: evidence.lossReason,
    })

    // ── writes only below ──
    let contactChanges: Partial<Lead> = {}
    if (evidence.contactAttempt) {
      actor.authorize('lead.activity', lead)
      const attempt = evidence.contactAttempt
      const at = attempt.occurredAt ? parseDate(attempt.occurredAt, 'contactAttempt.occurredAt', invalid) : ctx.now
      if (at.getTime() > ctx.now.getTime() + 300_000) throw invalid('A contact attempt cannot be in the future.')
      contactChanges = contactEffects(lead, { type: attempt.type, direction: 'outbound', outcome: attempt.outcome }, at)
      writeActivity(tx, ctx, lead.workspaceId, lead.id, actor.activityActor(), attempt.type, attempt.summary,
        { direction: 'outbound', outcome: attempt.outcome ?? null }, at)
    }

    let nextPending = [...pending]
    if (to === 'lost') {
      cancelFollowUps(tx, ctx, pending, 'Lead marked lost', actor.activityActor())
      nextPending = []
    }
    if (followUpInput && to !== 'lost') {
      nextPending.push(createFollowUp(tx, ctx, lead.workspaceId, lead.id, followUpInput, actor.activityActor(), actor.origin()))
    }

    const changes: Partial<Lead> = {
      ...contactChanges,
      status: to,
      // A custom sub-stage belongs to one canonical stage.
      pipelineStage: null,
      stageEnteredAt: ts(ctx.now),
      stagesEntered: { ...lead.stagesEntered, [to]: lead.stagesEntered[to] ?? ts(ctx.now) },
      qualification,
      proposal,
      negotiation,
      noFollowUpReason: nextPending.length ? null : evidence.noFollowUpReason ?? null,
      lossReason: to === 'lost' ? evidence.lossReason! : null,
      lossNote: to === 'lost' ? evidence.lossNote ?? null : null,
      lastActivityAt: ts(ctx.now),
      ...nextFollowUp(nextPending),
    }
    // A pending conversion request only makes sense for a Won lead.
    if (options.type === 'reopened') changes.conversionState = 'none'

    writeActivity(tx, ctx, lead.workspaceId, lead.id, actor.activityActor(), options.type,
      options.type === 'reopened' ? `Reopened into ${to}` : `Stage changed from ${lead.status} to ${to}`,
      {
        from: lead.status, to, reason: options.reason ?? null, skipped: options.skipped,
        lossReason: to === 'lost' ? evidence.lossReason : null,
        lossNote: to === 'lost' ? evidence.lossNote ?? null : null,
        previousLossReason: options.type === 'reopened' ? lead.lossReason : null,
      })
    this.audit.record(tx, lead.workspaceId, actor.activityActor(), {
      action: `lead.${options.type}`, leadId: lead.id,
      details: { from: lead.status, to, reason: options.reason ?? null, skipped: options.skipped },
    })
    emitEvent(tx, this.store, lead.workspaceId, {
      type: 'lead.status_changed', leadId: lead.id, origin: actor.origin(),
      before: { status: lead.status }, after: { status: to },
    }, ctx.now)
    if (isOpenStage(to)) scheduleInactivity(tx, ctx, lead.workspaceId, lead.id, ctx.now)
    return writeLeadUpdate(tx, ctx, lead, changes, actor.origin())
  }

  async archive(actor: Actor, leadId: string, dto: ArchiveLeadDto) {
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.archive', dto.revision)
      if (lead.archived) return lead
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'archived', 'Lead archived', { reason: dto.reason })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.archived', leadId, details: { reason: dto.reason } })
      // Reminder, SLA and automation jobs re-check "archived" before acting, so pending reminders are void.
      return writeLeadUpdate(tx, ctx, lead, {
        archived: true, archivedAt: ts(ctx.now), archivedBy: actor.uid, archiveReason: dto.reason,
      }, actor.origin())
    })
    return this.view(updated, actor, await this.settings.get(actor.workspaceId))
  }

  async restore(actor: Actor, leadId: string, revision: number) {
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.archive', revision)
      if (!lead.archived) return lead
      const pending = await readPendingFollowUps(tx, this.store, actor.workspaceId, leadId)
      // Reminders are rescheduled under a new version; anything queued before archiving stays void.
      for (const f of pending) {
        if (f.dueAt.toDate() <= ctx.now) continue
        const next = { ...f, scheduleVersion: f.scheduleVersion + 1 }
        tx.update(this.store.doc(actor.workspaceId, 'leadFollowUps', f.id), { scheduleVersion: next.scheduleVersion, updatedAt: ts(ctx.now) })
        scheduleFollowUpJobs(tx, ctx, actor.workspaceId, next)
      }
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'restored', 'Lead restored from archive')
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.restored', leadId })
      scheduleInactivity(tx, ctx, actor.workspaceId, leadId, ctx.now)
      return writeLeadUpdate(tx, ctx, lead, {
        archived: false, archivedAt: null, archivedBy: null, archiveReason: null, lastActivityAt: ts(ctx.now),
        ...nextFollowUp(pending),
      }, actor.origin())
    })
    return this.view(updated, actor, await this.settings.get(actor.workspaceId))
  }

  async setConsent(actor: Actor, leadId: string, dto: ConsentDto) {
    const updated = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.edit', dto.revision)
      const contactKey = dto.channel === 'email' ? lead.emailKey : lead.phoneKey
      const suppressionRef = contactKey
        ? this.store.doc(actor.workspaceId, 'leadSuppression', stableId(dto.channel, contactKey))
        : null
      const suppression = suppressionRef ? await tx.get(suppressionRef) : null
      if (dto.status !== 'opted_out' && (suppression?.exists || lead.consent[dto.channel].status === 'opted_out')) {
        throw new ApiError('SUPPRESSED', 'This contact opted out of this channel. An opt-out cannot be reversed here.')
      }
      const consent = { ...lead.consent, [dto.channel]: { status: dto.status, source: dto.source, updatedAt: ts(ctx.now) } }
      if (dto.status === 'opted_out') {
        if (suppressionRef && contactKey) {
          // Only a hash of the contact is retained.
          tx.set(suppressionRef, {
            workspaceId: actor.workspaceId, channel: dto.channel, contactHash: sha256(contactKey),
            reason: 'opt_out', source: dto.source, actorId: actor.uid, at: ts(ctx.now),
          })
        }
        emitEvent(tx, this.store, actor.workspaceId, {
          type: 'lead.opted_out', leadId, origin: actor.origin(), after: { channel: dto.channel },
        }, ctx.now)
      }
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'consent_changed',
        `${dto.channel} permission set to ${dto.status}`, { channel: dto.channel, status: dto.status, source: dto.source })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
        action: 'lead.consent_changed', leadId, details: { channel: dto.channel, status: dto.status },
      })
      return writeLeadUpdate(tx, ctx, lead, { consent, consentStatus: consentSummary(consent, lead.preferredChannel) }, actor.origin())
    })
    return this.view(updated, actor, await this.settings.get(actor.workspaceId))
  }

  /** Later touches are appended; the lead keeps its original source and campaign. */
  async addTouch(actor: Actor, leadId: string, dto: TouchDto) {
    await this.assertKnownSource(actor.workspaceId, dto.source)
    const now = this.clock.now()
    const occurredAt = dto.occurredAt ? parseDate(dto.occurredAt, 'occurredAt', invalid) : now
    if (occurredAt.getTime() > now.getTime() + 300_000) throw invalid('A touch cannot be in the future.')
    await this.store.db.runTransaction(async (tx) => {
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.edit')
      tx.set(this.store.col(actor.workspaceId, 'leadTouches').doc(), {
        workspaceId: actor.workspaceId, leadId: lead.id, source: dto.source, sourceDetail: dto.sourceDetail ?? null,
        campaignId: dto.campaignId ?? null, utm: {}, occurredAt: ts(occurredAt), createdAt: ts(now),
      })
    })
    return this.touches(actor, leadId)
  }

  async touches(actor: Actor, leadId: string) {
    await this.load(actor, leadId)
    const snap = await this.store.col(actor.workspaceId, 'leadTouches').where('leadId', '==', leadId).orderBy('occurredAt', 'asc').limit(200).get()
    return { items: snap.docs.map((d) => ({ id: d.id, ...serialize<object>(d.data()) })) }
  }
}
