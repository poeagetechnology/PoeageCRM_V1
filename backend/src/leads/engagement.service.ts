import { Injectable } from '@nestjs/common'
import { dayBounds } from '../common/calendar'
import { Clock } from '../common/clock'
import { ApiError, invalid, notFound } from '../common/errors'
import { applyCursor, DEFAULT_PAGE_SIZE, encodeCursor, Page, pageQueries, SortSpec } from '../common/pagination'
import { parseDate, serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import { emitEvent } from '../jobs/enqueue'
import type { Actor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import { FollowUpListDto, LogActivityDto, NewFollowUpDto, PageQueryDto, UpdateFollowUpDto } from './lead.dto'
import {
  assertNotArchived, assertWritable, contactEffects, createFollowUp, DomainContext, FollowUpRecord, nextFollowUp,
  readLead, readLeadForWrite, readPendingFollowUps, scheduleFollowUpJobs, scheduleInactivity, writeActivity, writeLeadUpdate,
} from './lead-domain'
import { FollowUp, isOpenStage, Lead, LeadRecord } from './lead.types'
import { LeadsService } from './leads.service'

@Injectable()
export class EngagementService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly leads: LeadsService,
    private readonly clock: Clock,
  ) {}

  private async context(workspaceId: string): Promise<DomainContext> {
    return { store: this.store, settings: await this.settings.get(workspaceId), now: this.clock.now() }
  }

  // ─── Activities ─────────────────────────────────────────

  async logActivity(actor: Actor, leadId: string, dto: LogActivityDto) {
    const direction = dto.type === 'reply' ? 'inbound' : dto.type === 'note' ? undefined : dto.direction ?? 'outbound'
    if (dto.type === 'call' && !dto.outcome) throw invalid('Record the outcome of the call.', { outcome: 'Required for calls.' })
    const lead = await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const current = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.activity')
      assertNotArchived(current)
      const at = dto.occurredAt ? parseDate(dto.occurredAt, 'occurredAt', invalid) : ctx.now
      if (at.getTime() > ctx.now.getTime() + 300_000) throw invalid('An activity cannot be in the future.', { occurredAt: 'In the future.' })

      const changes: Partial<Lead> = {
        ...contactEffects(current, { type: dto.type, direction, outcome: dto.outcome }, at),
        lastActivityAt: ts(ctx.now),
      }
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), dto.type, dto.summary, {
        direction: direction ?? null, outcome: dto.outcome ?? null, details: dto.details ?? null,
        durationMinutes: dto.durationMinutes ?? null,
      }, at)
      if (direction === 'inbound') {
        emitEvent(tx, this.store, actor.workspaceId, {
          type: 'lead.customer_replied', leadId, origin: actor.origin(), after: { channel: dto.type },
        }, ctx.now)
      }
      scheduleInactivity(tx, ctx, actor.workspaceId, leadId, ctx.now)
      return writeLeadUpdate(tx, ctx, current, changes, actor.origin())
    })
    return this.leads.view(lead, actor, await this.settings.get(actor.workspaceId))
  }

  async listActivities(actor: Actor, leadId: string, query: PageQueryDto): Promise<Page<unknown>> {
    await this.leads.load(actor, leadId)
    const q = this.store.col(actor.workspaceId, 'leadActivities').where('leadId', '==', leadId)
    const page = await pageQueries([q], { field: 'at', direction: 'desc' }, query.cursor, query.pageSize ?? DEFAULT_PAGE_SIZE)
    return { ...page, items: page.items.map((d) => ({ id: d.id, ...serialize<object>(d.data()) })) }
  }

  // ─── Follow-ups ─────────────────────────────────────────

  async createFollowUp(actor: Actor, leadId: string, dto: NewFollowUpDto) {
    const dueAt = parseDate(dto.dueAt, 'dueAt', invalid)
    if (dueAt.getTime() < this.clock.now().getTime() - 60_000) throw invalid('Choose a due time in the future.', { dueAt: 'In the past.' })
    if (dto.ownerId) await this.leads.assertEligibleOwner(actor.workspaceId, dto.ownerId)
    return this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'lead.followup')
      assertNotArchived(lead)
      if (lead.status === 'lost') throw new ApiError('CONFLICT', 'Reopen this lost lead before scheduling a follow-up.')
      const pending = await readPendingFollowUps(tx, this.store, actor.workspaceId, leadId)
      const followUp = createFollowUp(tx, ctx, actor.workspaceId, leadId, {
        type: dto.type, title: dto.title, notes: dto.notes, dueAt, ownerId: dto.ownerId ?? lead.assignedTo ?? actor.uid,
      }, actor.activityActor(), actor.origin())
      scheduleInactivity(tx, ctx, actor.workspaceId, leadId, ctx.now)
      writeLeadUpdate(tx, ctx, lead, {
        ...nextFollowUp([...pending, followUp]), noFollowUpReason: null, lastActivityAt: ts(ctx.now),
      }, actor.origin())
      return serialize(followUp)
    })
  }

  async updateFollowUp(actor: Actor, followUpId: string, dto: UpdateFollowUpDto) {
    const ref = this.store.doc<FollowUp>(actor.workspaceId, 'leadFollowUps', followUpId)
    return this.store.db.runTransaction(async (tx) => {
      const ctx = await this.context(actor.workspaceId)
      const snap = await tx.get(ref)
      const data = snap.data()
      if (!data) throw notFound('Follow-up')
      let lead: LeadRecord
      try {
        lead = await readLead(tx, this.store, actor.workspaceId, data.leadId)
        actor.authorize('lead.followup', lead)
      } catch (error) {
        // Do not reveal that a follow-up exists on a lead the caller cannot see.
        if (error instanceof ApiError && error.code === 'NOT_FOUND') throw notFound('Follow-up')
        throw error
      }
      assertWritable(lead)
      assertNotArchived(lead)
      const followUp: FollowUpRecord = { id: snap.id, ...data }
      if (followUp.status !== 'pending') {
        if (dto.action === 'complete' && followUp.status === 'completed' && followUp.outcome === dto.outcome) return serialize(followUp)
        throw new ApiError('CONFLICT', `This follow-up is already ${followUp.status}.`)
      }
      const pending = await readPendingFollowUps(tx, this.store, actor.workspaceId, lead.id)
      const others = pending.filter((f) => f.id !== followUp.id)
      let updated: FollowUpRecord
      let remaining = others

      if (dto.action === 'reschedule') {
        const dueAt = parseDate(dto.dueAt!, 'dueAt', invalid)
        if (dueAt.getTime() < ctx.now.getTime() - 60_000) throw invalid('Choose a due time in the future.', { dueAt: 'In the past.' })
        // The new version makes reminders queued for the old time obsolete.
        updated = { ...followUp, dueAt: ts(dueAt), scheduleVersion: followUp.scheduleVersion + 1, origin: actor.origin(), updatedAt: ts(ctx.now) }
        remaining = [...others, updated]
        scheduleFollowUpJobs(tx, ctx, actor.workspaceId, updated)
        writeActivity(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'follow_up_rescheduled',
          `Follow-up rescheduled: ${followUp.title}`,
          { followUpId, from: followUp.dueAt.toDate().toISOString(), to: dueAt.toISOString(), reason: dto.reason ?? null })
      } else if (dto.action === 'complete') {
        updated = {
          ...followUp, status: 'completed', outcome: dto.outcome!, completedAt: ts(ctx.now), completedBy: actor.uid, updatedAt: ts(ctx.now),
        }
        writeActivity(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'follow_up_completed',
          `Follow-up completed: ${followUp.title}`, { followUpId, outcome: dto.outcome })
      } else {
        updated = { ...followUp, status: 'cancelled', outcome: dto.reason ?? 'Cancelled', updatedAt: ts(ctx.now) }
        writeActivity(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'follow_up_cancelled',
          `Follow-up cancelled: ${followUp.title}`, { followUpId, reason: dto.reason ?? null })
      }

      const { id: _id, ...stored } = updated
      tx.set(ref, stored)
      if (isOpenStage(lead.status)) scheduleInactivity(tx, ctx, actor.workspaceId, lead.id, ctx.now)
      writeLeadUpdate(tx, ctx, lead, { ...nextFollowUp(remaining), lastActivityAt: ts(ctx.now) }, actor.origin())
      return serialize(updated)
    })
  }

  async followUpsForLead(actor: Actor, leadId: string) {
    await this.leads.load(actor, leadId)
    const snap = await this.store.col<FollowUp>(actor.workspaceId, 'leadFollowUps')
      .where('leadId', '==', leadId).orderBy('dueAt', 'asc').limit(200).get()
    return { items: snap.docs.map((d) => serialize({ id: d.id, ...d.data() })) }
  }

  /** Workspace list, filtered by the access each follow-up's lead grants. */
  async listFollowUps(actor: Actor, query: FollowUpListDto): Promise<Page<unknown>> {
    actor.require('lead.read')
    const settings = await this.settings.get(actor.workspaceId)
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE
    const now = this.clock.now()
    let base: FirebaseFirestore.Query = this.store.col(actor.workspaceId, 'leadFollowUps')
      .where('status', '==', query.status ?? 'pending')
    const owner = query.owner === 'me' ? actor.uid : query.owner
    if (owner) base = base.where('ownerId', '==', owner)

    let from = query.from ? parseDate(query.from, 'from', invalid) : null
    let to = query.to ? parseDate(query.to, 'to', invalid) : null
    if (query.due) {
      const { start, end } = dayBounds(now, settings.calendar.timezone)
      if (query.due === 'overdue') to = now
      if (query.due === 'today') [from, to] = [start, end]
      if (query.due === 'week') [from, to] = [start, new Date(start.getTime() + 7 * 86_400_000)]
    }
    if (from) base = base.where('dueAt', '>=', ts(from))
    if (to) base = base.where('dueAt', '<', ts(to))

    const sort: SortSpec = { field: 'dueAt', direction: 'asc' }
    const visible: { doc: FirebaseFirestore.QueryDocumentSnapshot; lead: LeadRecord }[] = []
    let cursor = query.cursor
    let exhausted = false
    // Bounded scan: filtering happens before the page is cut, so pages stay full.
    for (let round = 0; round < 20 && visible.length <= pageSize && !exhausted; round++) {
      const snap = await applyCursor(base, sort, cursor).limit(100).get()
      if (snap.empty) {
        exhausted = true
        break
      }
      const leadIds = [...new Set(snap.docs.map((d) => d.get('leadId') as string))]
      const leadSnaps = await this.store.db.getAll(...leadIds.map((id) => this.store.doc(actor.workspaceId, 'leads', id)))
      const byId = new Map(leadSnaps.filter((s) => s.exists).map((s) => [s.id, { id: s.id, ...(s.data() as Lead) }]))
      for (const doc of snap.docs) {
        const lead = byId.get(doc.get('leadId'))
        if (lead && !lead.archived && actor.allows('lead.read', lead)) visible.push({ doc, lead })
      }
      cursor = encodeCursor(sort, snap.docs[snap.docs.length - 1])
      exhausted = snap.size < 100
    }
    const page = visible.slice(0, pageSize)
    return {
      items: page.map(({ doc, lead }) => serialize({
        id: doc.id, ...doc.data(),
        lead: { id: lead.id, name: lead.name, company: lead.company, status: lead.status },
      })),
      // If the scan limit was reached first, the client continues from the scan position.
      nextCursor: visible.length > pageSize
        ? encodeCursor(sort, page[page.length - 1].doc)
        : exhausted ? null : cursor ?? null,
      pageSize,
    }
  }
}
