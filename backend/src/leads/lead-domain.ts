// Transaction helpers shared by the API and the worker. Firestore requires every
// read in a transaction to happen before the first write, so helpers are split
// into "read" and "write" functions.
import { FieldValue, Timestamp, Transaction } from 'firebase-admin/firestore'
import { addBusinessMinutes } from '../common/calendar'
import { ApiError, notFound } from '../common/errors'
import { stableId } from '../common/hash'
import { normalizeCompany, normalizeEmail, normalizePhone, normalizeText, searchPrefixes } from '../common/normalize'
import { toDate, ts } from '../common/serialize'
import type { Store } from '../data/store'
import { emitEvent, enqueueJob, Writer } from '../jobs/enqueue'
import type { Actor, ActivityActor } from '../policy/actor'
import type { Permission } from '../policy/permissions'
import type { LeadSettings } from '../settings/settings.types'
import {
  ActivityType, Channel, CHANNELS, Consent, ConsentStatus, EventOrigin, FollowUp, FollowUpType, isOpenStage, Lead, LeadRecord,
} from './lead.types'
import { computeScore } from './scoring'

export const DAY_MS = 86_400_000

export interface DomainContext {
  store: Store
  settings: LeadSettings
  now: Date
}

export async function readLead(tx: Transaction, store: Store, workspaceId: string, leadId: string): Promise<LeadRecord> {
  const snap = await tx.get(store.doc<Lead>(workspaceId, 'leads', leadId))
  const data = snap.data()
  if (!data || data.workspaceId !== workspaceId) throw notFound('Lead')
  return { id: snap.id, ...data }
}

/** Loads a lead for a change: record-level authorization, merge state and optimistic revision. */
export async function readLeadForWrite(
  tx: Transaction,
  store: Store,
  actor: Actor,
  leadId: string,
  permission: Permission,
  expectedRevision?: number,
): Promise<LeadRecord> {
  const lead = await readLead(tx, store, actor.workspaceId, leadId)
  actor.authorize(permission, lead)
  assertWritable(lead)
  assertRevision(lead, expectedRevision)
  return lead
}

export function assertWritable(lead: LeadRecord) {
  if (lead.mergedIntoId) {
    throw new ApiError('CONFLICT', 'This lead was merged into another record.', { mergedIntoId: lead.mergedIntoId })
  }
}

export function assertNotArchived(lead: LeadRecord) {
  if (lead.archived) throw new ApiError('CONFLICT', 'Restore this archived lead before changing it.')
}

export function assertRevision(lead: LeadRecord, expected?: number) {
  if (expected !== undefined && expected !== lead.revision) {
    throw new ApiError('REVISION_CONFLICT', 'This lead was changed by someone else. Reload to see the latest version.', {
      currentRevision: lead.revision,
    })
  }
}

export function writeActivity(
  writer: Writer,
  ctx: DomainContext,
  workspaceId: string,
  leadId: string,
  actor: ActivityActor,
  type: ActivityType,
  summary: string,
  payload: Record<string, unknown> = {},
  at: Date = ctx.now,
  id?: string,
) {
  const col = ctx.store.col(workspaceId, 'leadActivities')
  ;(writer as Transaction).set(id ? col.doc(id) : col.doc(), {
    workspaceId, leadId, type, actor, summary: summary.slice(0, 500), payload,
    at: ts(at),
    createdAt: ts(ctx.now),
  })
}

export function matchKeyRefs(store: Store, workspaceId: string, keys: { emailKey: string | null; phoneKey: string | null }) {
  const out: { type: 'email' | 'phone'; value: string; ref: FirebaseFirestore.DocumentReference }[] = []
  if (keys.emailKey) out.push({ type: 'email', value: keys.emailKey, ref: store.doc(workspaceId, 'leadMatchKeys', stableId('email', keys.emailKey)) })
  if (keys.phoneKey) out.push({ type: 'phone', value: keys.phoneKey, ref: store.doc(workspaceId, 'leadMatchKeys', stableId('phone', keys.phoneKey)) })
  return out
}

export function writeMatchKeys(
  writer: Writer,
  store: Store,
  workspaceId: string,
  leadId: string,
  before: { emailKey: string | null; phoneKey: string | null },
  after: { emailKey: string | null; phoneKey: string | null },
) {
  const next = matchKeyRefs(store, workspaceId, after)
  for (const old of matchKeyRefs(store, workspaceId, before)) {
    if (!next.some((n) => n.ref.path === old.ref.path)) {
      ;(writer as Transaction).set(old.ref, { leadIds: FieldValue.arrayRemove(leadId) }, { merge: true })
    }
  }
  for (const key of next) {
    ;(writer as Transaction).set(key.ref, { workspaceId, type: key.type, leadIds: FieldValue.arrayUnion(leadId) }, { merge: true })
  }
}

export const pairKey = (a: string, b: string) => stableId(...[a, b].sort())

export interface DuplicateCandidate {
  lead: LeadRecord
  matchedOn: ('email' | 'phone')[]
}

/** Exact normalized email/phone matches, excluding merged records and dismissed pairs. */
export async function findDuplicatesInTx(
  tx: Transaction,
  store: Store,
  workspaceId: string,
  keys: { emailKey: string | null; phoneKey: string | null },
  selfId?: string,
): Promise<DuplicateCandidate[]> {
  const refs = matchKeyRefs(store, workspaceId, keys)
  const matches = new Map<string, Set<'email' | 'phone'>>()
  for (const key of refs) {
    const snap = await tx.get(key.ref)
    for (const id of (snap.get('leadIds') as string[] | undefined) ?? []) {
      if (id === selfId) continue
      if (!matches.has(id)) matches.set(id, new Set())
      matches.get(id)!.add(key.type)
    }
  }
  const out: DuplicateCandidate[] = []
  for (const [id, types] of [...matches].slice(0, 20)) {
    const snap = await tx.get(store.doc<Lead>(workspaceId, 'leads', id))
    const data = snap.data()
    if (!data || data.mergedIntoId) continue
    if (selfId) {
      const review = await tx.get(store.doc(workspaceId, 'leadDuplicates', pairKey(selfId, id)))
      if (review.get('status') === 'dismissed') continue
    }
    out.push({ lead: { id, ...data }, matchedOn: [...types] })
  }
  return out
}

/** Records candidates for human review. Nothing is ever merged automatically. */
export function writeDuplicateReviews(
  writer: Writer,
  ctx: DomainContext,
  workspaceId: string,
  leadId: string,
  candidates: { id: string; matchedOn: string[] }[],
  origin: EventOrigin,
) {
  for (const candidate of candidates) {
    const key = pairKey(leadId, candidate.id)
    ;(writer as Transaction).set(ctx.store.doc(workspaceId, 'leadDuplicates', key), {
      workspaceId,
      leadIds: [leadId, candidate.id].sort(),
      matchedOn: candidate.matchedOn,
      kind: candidate.matchedOn.includes('fuzzy_company') ? 'fuzzy' : 'exact',
      status: 'pending',
      detectedAt: ts(ctx.now),
      decidedBy: null,
      decidedAt: null,
      reason: null,
    })
  }
  if (candidates.length) {
    writeActivity(writer, ctx, workspaceId, leadId, { type: 'system', id: null, name: 'System' }, 'duplicate_detected',
      `Possible duplicate of ${candidates.length} record(s) flagged for review`, { candidateIds: candidates.map((c) => c.id) })
    emitEvent(writer, ctx.store, workspaceId, {
      type: 'lead.duplicate_detected', leadId, origin,
      after: { candidateIds: candidates.map((c) => c.id) },
    }, ctx.now)
  }
}

export function emptyConsent(): Consent {
  return Object.fromEntries(CHANNELS.map((c) => [c, { status: 'unknown', source: null, updatedAt: null }])) as Consent
}

export function consentSummary(consent: Consent, preferred: Channel | null): ConsentStatus {
  if (preferred) return consent[preferred].status
  const statuses = CHANNELS.map((c) => consent[c].status)
  if (statuses.every((s) => s === 'opted_out')) return 'opted_out'
  return statuses.includes('granted') ? 'granted' : 'unknown'
}

/** Derived lookup fields. Call whenever name, company, email or phone change. */
export function derivedKeys(
  values: { name: string; company: string; email: string | null; phone: string | null },
  countryCode: string,
) {
  return {
    emailKey: normalizeEmail(values.email),
    phoneKey: normalizePhone(values.phone, countryCode),
    nameKey: normalizeText(values.name),
    companyKey: normalizeCompany(values.company),
    searchPrefixes: searchPrefixes(values.name, values.company),
  }
}

/** Recomputes the score and reports a crossing of the high-priority threshold. */
export function scoreChanges(
  previousScore: number | null,
  lead: Lead,
  settings: LeadSettings,
): { changes: Pick<Lead, 'score' | 'scoreVersion' | 'scoreBreakdown'>; crossed: boolean } {
  const breakdown = computeScore(lead, settings.scoring)
  const threshold = settings.scoring.highPriorityThreshold
  return {
    changes: { score: breakdown.total, scoreVersion: breakdown.version, scoreBreakdown: breakdown },
    crossed: (previousScore ?? 0) < threshold && breakdown.total >= threshold,
  }
}

/** Applies changes to a lead: rescoring, revision bump and threshold event in one place. */
export function writeLeadUpdate(
  writer: Writer,
  ctx: DomainContext,
  lead: LeadRecord,
  changes: Partial<Lead>,
  origin: EventOrigin,
): LeadRecord {
  if (changes.status) changes = { ...changes, isOpen: isOpenStage(changes.status) }
  const merged: LeadRecord = { ...lead, ...changes }
  const scored = scoreChanges(lead.score, merged, ctx.settings)
  const update: Partial<Lead> = { ...changes, ...scored.changes, revision: lead.revision + 1, updatedAt: ts(ctx.now) }
  ;(writer as Transaction).update(ctx.store.doc(lead.workspaceId, 'leads', lead.id), update as FirebaseFirestore.DocumentData)
  if (scored.crossed && !merged.archived && isOpenStage(merged.status)) {
    emitEvent(writer, ctx.store, lead.workspaceId, {
      type: 'lead.score_threshold_crossed', leadId: lead.id, origin,
      before: { score: lead.score }, after: { score: scored.changes.score },
    }, ctx.now)
  }
  return { ...merged, ...update }
}

/**
 * Moves ownership. Open work owned by the previous owner (or nobody) follows the
 * lead. All reads (pending follow-ups) must already have happened.
 */
export function writeAssignment(
  writer: Writer,
  ctx: DomainContext,
  lead: LeadRecord,
  ownerId: string | null,
  pending: FollowUpRecord[],
  actor: ActivityActor,
  origin: EventOrigin,
  options: { type?: 'assigned' | 'claimed'; reason?: string | null; extra?: Partial<Lead> } = {},
): LeadRecord {
  const moved = pending.filter((f) => f.ownerId === lead.assignedTo || f.ownerId === null)
  for (const f of moved) {
    ;(writer as Transaction).update(ctx.store.doc(lead.workspaceId, 'leadFollowUps', f.id), { ownerId, updatedAt: ts(ctx.now) })
  }
  writeActivity(writer, ctx, lead.workspaceId, lead.id, actor, options.type ?? 'assigned',
    ownerId ? (options.type === 'claimed' ? 'Claimed from the unassigned queue' : 'Owner assigned') : 'Returned to the unassigned queue',
    { from: lead.assignedTo, to: ownerId, reason: options.reason ?? null })
  if (ownerId) {
    emitEvent(writer, ctx.store, lead.workspaceId, {
      type: 'lead.assigned', leadId: lead.id, origin,
      before: { assignedTo: lead.assignedTo }, after: { assignedTo: ownerId },
    }, ctx.now)
  }
  return writeLeadUpdate(writer, ctx, lead, { ...options.extra, assignedTo: ownerId }, origin)
}

export type FollowUpRecord = FollowUp & { id: string }

export async function readPendingFollowUps(tx: Transaction, store: Store, workspaceId: string, leadId: string): Promise<FollowUpRecord[]> {
  const snap = await tx.get(
    store.col<FollowUp>(workspaceId, 'leadFollowUps').where('leadId', '==', leadId).where('status', '==', 'pending'),
  )
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

/** nextFollowUpAt is always the earliest pending item. */
export function nextFollowUp(pending: Pick<FollowUpRecord, 'id' | 'dueAt'>[]) {
  const first = [...pending].sort((a, b) => a.dueAt.toMillis() - b.dueAt.toMillis() || a.id.localeCompare(b.id))[0]
  return { nextFollowUpAt: first?.dueAt ?? null, primaryFollowUpId: first?.id ?? null }
}

export function scheduleFollowUpJobs(
  writer: Writer,
  ctx: DomainContext,
  workspaceId: string,
  followUp: FollowUpRecord,
) {
  const payload = { followUpId: followUp.id, leadId: followUp.leadId, scheduleVersion: followUp.scheduleVersion }
  const due = followUp.dueAt.toDate()
  enqueueJob(writer, ctx.store, workspaceId, 'follow_up_due', payload,
    { now: ctx.now, dueAt: due, id: `fu-due-${followUp.id}-${followUp.scheduleVersion}` })
  enqueueJob(writer, ctx.store, workspaceId, 'follow_up_overdue', payload, {
    now: ctx.now,
    dueAt: new Date(due.getTime() + ctx.settings.sla.overdueGraceMinutes * 60_000),
    id: `fu-overdue-${followUp.id}-${followUp.scheduleVersion}`,
  })
}

export interface NewFollowUp {
  id?: string
  type: FollowUpType
  title: string
  notes?: string | null
  dueAt: Date
  ownerId: string | null
}

export function createFollowUp(
  writer: Writer,
  ctx: DomainContext,
  workspaceId: string,
  leadId: string,
  input: NewFollowUp,
  actor: ActivityActor,
  origin: EventOrigin,
): FollowUpRecord {
  const ref = input.id
    ? ctx.store.doc(workspaceId, 'leadFollowUps', input.id)
    : ctx.store.col(workspaceId, 'leadFollowUps').doc()
  const followUp: FollowUp = {
    workspaceId, leadId,
    ownerId: input.ownerId,
    type: input.type,
    title: input.title.slice(0, 200),
    notes: input.notes ?? null,
    dueAt: ts(input.dueAt),
    status: 'pending',
    outcome: null,
    completedAt: null,
    completedBy: null,
    scheduleVersion: 1,
    origin,
    createdBy: actor.id ?? actor.type,
    createdAt: ts(ctx.now),
    updatedAt: ts(ctx.now),
  }
  ;(writer as Transaction).set(ref, followUp)
  const record = { id: ref.id, ...followUp }
  scheduleFollowUpJobs(writer, ctx, workspaceId, record)
  writeActivity(writer, ctx, workspaceId, leadId, actor, 'follow_up_created', `Follow-up scheduled: ${followUp.title}`,
    { followUpId: ref.id, dueAt: input.dueAt.toISOString(), type: input.type })
  return record
}

export function cancelFollowUps(
  writer: Writer,
  ctx: DomainContext,
  followUps: FollowUpRecord[],
  reason: string,
  actor: ActivityActor,
) {
  for (const f of followUps) {
    ;(writer as Transaction).update(ctx.store.doc(f.workspaceId, 'leadFollowUps', f.id), {
      status: 'cancelled', outcome: reason, updatedAt: ts(ctx.now),
    })
    writeActivity(writer, ctx, f.workspaceId, f.leadId, actor, 'follow_up_cancelled', `Follow-up cancelled: ${f.title}`,
      { followUpId: f.id, reason })
  }
}

/** One schedule per lead; newer human activity replaces it. */
export function scheduleInactivity(writer: Writer, ctx: DomainContext, workspaceId: string, leadId: string, basis: Date) {
  enqueueJob(writer, ctx.store, workspaceId, 'inactivity_check', { leadId, basisAt: basis.toISOString() }, {
    now: ctx.now,
    dueAt: new Date(basis.getTime() + ctx.settings.sla.staleAfterDays * DAY_MS),
    id: `inactive-${leadId}`,
  })
}

export function firstResponseDue(createdAt: Date, settings: LeadSettings): Date {
  return addBusinessMinutes(createdAt, settings.sla.firstResponseBusinessMinutes, settings.calendar)
}

export interface ContactInput {
  type: 'call' | 'email' | 'whatsapp' | 'meeting' | 'reply' | 'note'
  direction?: 'outbound' | 'inbound'
  outcome?: string | null
}

const later = (current: Timestamp | null, at: Date) => (!current || (toDate(current)?.getTime() ?? 0) < at.getTime() ? ts(at) : current)

/**
 * An outgoing attempt is the first sales response. Answered calls and customer
 * replies are also tracked separately. Notes never count as contact.
 */
export function contactEffects(lead: Lead, input: ContactInput, at: Date): Partial<Lead> {
  if (input.type === 'note') return {}
  const inbound = input.type === 'reply' || input.direction === 'inbound'
  const answered = input.type === 'call' && input.outcome === 'answered'
  const attempt = !inbound
  const engagement = { ...lead.engagement }
  const changes: Partial<Lead> = {}

  if (attempt) {
    if (!lead.firstResponseAt || at < lead.firstResponseAt.toDate()) changes.firstResponseAt = ts(at)
  }
  if (attempt || answered || input.type === 'meeting' || input.type === 'reply') {
    changes.lastContactedAt = later(lead.lastContactedAt, at)
  }
  if (answered) changes.lastAnsweredCallAt = later(lead.lastAnsweredCallAt, at)
  if (input.type === 'reply' || (input.type === 'email' && inbound) || (input.type === 'whatsapp' && inbound)) {
    engagement.replies++
    changes.lastCustomerReplyAt = later(lead.lastCustomerReplyAt, at)
  }
  if (input.type === 'meeting') engagement.meetings++
  if (answered || input.type === 'meeting' || inbound) engagement.interactions++
  changes.engagement = engagement
  return changes
}

export const isContactAttempt = (input: ContactInput) =>
  input.type !== 'note' && input.type !== 'reply' && input.direction !== 'inbound'
