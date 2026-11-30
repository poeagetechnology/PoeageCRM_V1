import { Injectable } from '@nestjs/common'
import { DocumentReference, FieldValue, Transaction } from 'firebase-admin/firestore'
import { AuditService } from '../audit/audit.service'
import { Clock } from '../common/clock'
import { retryOnContention } from '../common/contention'
import { ApiError, forbidden, invalid, notFound } from '../common/errors'
import { stableId } from '../common/hash'
import { provided } from '../common/partial'
import { serialize, ts } from '../common/serialize'
import { safeId, Store } from '../data/store'
import { emitEvent } from '../jobs/enqueue'
import { writeNotification } from '../notifications/notify'
import type { Actor, ActivityActor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import { ClientDetailsDto, ConversionDecisionDto, ConversionRequestDto, ConvertLeadDto } from './lead.dto'
import {
  assertNotArchived, assertRevision, assertWritable, cancelFollowUps, createFollowUp, DAY_MS, DomainContext,
  nextFollowUp, readLead, readPendingFollowUps, writeActivity, writeLeadUpdate,
} from './lead-domain'
import { EventOrigin, Lead, LeadRecord } from './lead.types'
import { assertTransition } from './stages'
import { LeadsService } from './leads.service'

/** The legacy Client type requires all five; none is ever invented. */
export const REQUIRED_CLIENT_FIELDS = ['name', 'company', 'email', 'phone', 'industry'] as const

export function buildClientFields(lead: Lead, overrides: ClientDetailsDto | undefined) {
  const values: Record<string, string> = {}
  const missing: Record<string, string> = {}
  for (const field of REQUIRED_CLIENT_FIELDS) {
    const value = (overrides?.[field] ?? lead[field] ?? '').toString().trim()
    if (value) values[field] = value
    else missing[`client.${field}`] = `The Client record needs ${/^[aeiou]/.test(field) ? 'an' : 'a'} ${field}.`
  }
  return { values, missing }
}

export interface ConversionOptions {
  /** Automation idempotency marker, checked and written in the same transaction. */
  effect?: { ref: DocumentReference; data: Record<string, unknown> }
  activityActor?: ActivityActor
  origin?: EventOrigin
  requireRequest?: boolean
}

export interface ConversionResult {
  leadId: string
  clientId: string
  alreadyConverted: boolean
  linkedExisting: boolean
  skippedByEffect?: boolean
}

@Injectable()
export class ConversionService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private async assertMembershipUnchanged(tx: Transaction, actor: Actor) {
    const member = await tx.get(this.store.member(actor.workspaceId, actor.uid))
    if (!member.exists || member.get('disabled') === true || member.get('role') !== actor.role) {
      throw forbidden('Your workspace access changed. Sign in again.')
    }
  }

  private async readClientInWorkspace(tx: Transaction, workspaceId: string, clientId: string) {
    const snap = await tx.get(this.store.clients().doc(safeId(clientId)))
    if (!snap.exists || snap.get('workspaceId') !== workspaceId) throw notFound('Client')
    return snap
  }

  async convert(actor: Actor, leadId: string, dto: ConvertLeadDto, options: ConversionOptions = {}): Promise<ConversionResult> {
    actor.require('lead.convert')
    const activityActor = options.activityActor ?? actor.activityActor()
    const origin = options.origin ?? actor.origin()

    // Safe to repeat: an aborted attempt saved nothing, and a recorded link is returned as is.
    return retryOnContention(() => this.store.db.runTransaction(async (tx) => {
      const ctx: DomainContext = { store: this.store, settings: await this.settings.getInTx(tx, actor.workspaceId), now: this.clock.now() }
      if (options.effect) {
        const done = await tx.get(options.effect.ref)
        if (done.exists) return { leadId, clientId: done.get('clientId') ?? '', alreadyConverted: true, linkedExisting: false, skippedByEffect: true }
      }
      await this.assertMembershipUnchanged(tx, actor)
      const lead = await readLead(tx, this.store, actor.workspaceId, leadId)
      actor.authorize('lead.convert', lead)
      assertWritable(lead)

      if (lead.convertedClientId) {
        if (options.effect) tx.set(options.effect.ref, { ...options.effect.data, clientId: lead.convertedClientId, outcome: 'already_converted' })
        return { leadId, clientId: lead.convertedClientId, alreadyConverted: true, linkedExisting: false }
      }
      assertNotArchived(lead)
      assertRevision(lead, dto.revision)
      if (options.requireRequest && lead.conversionState !== 'requested') {
        throw new ApiError('CONFLICT', 'There is no pending conversion request for this lead.')
      }

      const markingWon = lead.status !== 'won'
      if (markingWon) {
        if (!dto.markWon) {
          throw new ApiError('INVALID_TRANSITION', 'Record the lead as Won first, or choose "record Won and convert".')
        }
        actor.authorize('lead.transition', lead)
        assertTransition(lead.status, 'won', actor.allows('lead.transition.skip', lead))
      }

      const existing = dto.existingClientId
        ? await this.readClientInWorkspace(tx, actor.workspaceId, dto.existingClientId)
        : null

      const assignedPM = dto.client?.assignedPM
      if (assignedPM && !existing) {
        const pm = await tx.get(this.store.member(actor.workspaceId, assignedPM))
        if (!pm.exists || !['project_manager', 'admin'].includes(pm.get('role'))) {
          throw invalid('The project manager must be a project manager or admin in this workspace.', { 'client.assignedPM': 'Not eligible.' })
        }
      }
      let clientData: Record<string, unknown> | null = null
      if (!existing) {
        const { values, missing } = buildClientFields(lead, dto.client)
        if (Object.keys(missing).length) {
          throw invalid('Complete the required Client details, or link an existing Client.', missing)
        }
        clientData = {
          ...values,
          status: ctx.settings.conversion.newClientStatus,
          onboardingStage: ctx.settings.conversion.newClientOnboardingStage,
          ...(dto.client?.address ? { address: dto.client.address } : {}),
          ...(assignedPM ? { assignedPM } : {}),
          ...(dto.client?.confirmedTotalValue != null ? { totalValue: dto.client.confirmedTotalValue } : {}),
          workspaceId: actor.workspaceId,
          // Same convention as the existing clientsService.
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        }
      }
      const pending = await readPendingFollowUps(tx, this.store, actor.workspaceId, leadId)

      // ── writes only below ──
      const clientRef = existing ? existing.ref : this.store.clients().doc()
      if (clientData) tx.create(clientRef, clientData)

      if (markingWon) {
        writeActivity(tx, ctx, actor.workspaceId, leadId, activityActor, 'stage_changed', `Stage changed from ${lead.status} to won`,
          { from: lead.status, to: 'won', reason: 'Recorded with conversion' })
        emitEvent(tx, this.store, actor.workspaceId, {
          type: 'lead.status_changed', leadId, origin, before: { status: lead.status }, after: { status: 'won' },
        }, ctx.now)
      }
      cancelFollowUps(tx, ctx, pending.filter((f) => f.type !== 'onboarding'), 'Converted to a Client', activityActor)
      const remaining = pending.filter((f) => f.type === 'onboarding')

      const eventId = `converted-${leadId}`
      if (ctx.settings.conversion.createOnboardingTask) {
        // The ID derives from the conversion event, so onboarding is created once.
        remaining.push(createFollowUp(tx, ctx, actor.workspaceId, leadId, {
          id: `onboarding-${stableId(actor.workspaceId, eventId)}`,
          type: 'onboarding',
          title: `Onboard ${lead.company}`,
          dueAt: new Date(ctx.now.getTime() + ctx.settings.conversion.onboardingTaskDueDays * DAY_MS),
          ownerId: assignedPM ?? lead.assignedTo ?? actor.uid,
        }, activityActor, origin))
      }

      writeActivity(tx, ctx, actor.workspaceId, leadId, activityActor, 'converted',
        existing ? 'Linked to an existing Client' : 'Converted to a new Client',
        { clientId: clientRef.id, linkedExisting: Boolean(existing) }, ctx.now, eventId)
      emitEvent(tx, this.store, actor.workspaceId, {
        id: eventId, type: 'lead.converted', leadId, origin, after: { clientId: clientRef.id, status: 'won' },
      }, ctx.now)
      this.audit.record(tx, actor.workspaceId, activityActor, {
        action: 'lead.converted', leadId, details: { clientId: clientRef.id, linkedExisting: Boolean(existing), authorizedBy: actor.uid },
      })
      if (lead.conversionRequest && lead.conversionState === 'requested' && lead.conversionRequest.requestedBy !== actor.uid) {
        writeNotification(tx, this.store, actor.workspaceId, lead.conversionRequest.requestedBy, {
          kind: 'conversion_decided', title: 'Conversion approved', body: `${lead.company} is now a Client.`, leadId,
        }, `${eventId}:decision`, ctx.now)
      }
      writeLeadUpdate(tx, ctx, lead, {
        status: 'won',
        stageEnteredAt: markingWon ? ts(ctx.now) : lead.stageEnteredAt,
        stagesEntered: { ...lead.stagesEntered, won: lead.stagesEntered.won ?? ts(ctx.now) },
        convertedClientId: clientRef.id,
        convertedAt: ts(ctx.now),
        conversionState: 'converted',
        conversionRequest: lead.conversionRequest
          ? { ...lead.conversionRequest, decidedBy: actor.uid, decidedAt: ts(ctx.now) }
          : null,
        lastActivityAt: ts(ctx.now),
        ...nextFollowUp(remaining),
      }, origin)
      if (options.effect) tx.set(options.effect.ref, { ...options.effect.data, clientId: clientRef.id, outcome: 'converted' })
      return { leadId, clientId: clientRef.id, alreadyConverted: false, linkedExisting: Boolean(existing) }
    }))
  }

  async requestConversion(actor: Actor, leadId: string, dto: ConversionRequestDto, options: ConversionOptions = {}) {
    actor.require('lead.convert.request')
    const activityActor = options.activityActor ?? actor.activityActor()
    const origin = options.origin ?? actor.origin()
    // Safe to repeat: an existing request or Client link is returned as is.
    return retryOnContention(() => this.store.db.runTransaction(async (tx) => {
      const ctx: DomainContext = { store: this.store, settings: await this.settings.getInTx(tx, actor.workspaceId), now: this.clock.now() }
      if (options.effect) {
        const done = await tx.get(options.effect.ref)
        if (done.exists) return { leadId, conversionState: done.get('conversionState') as string, clientId: null, skippedByEffect: true }
      }
      await this.assertMembershipUnchanged(tx, actor)
      const lead = await readLead(tx, this.store, actor.workspaceId, leadId)
      actor.authorize('lead.convert.request', lead)
      assertWritable(lead)
      const finish = (conversionState: string) => {
        if (options.effect) tx.set(options.effect.ref, { ...options.effect.data, conversionState })
        return { leadId, conversionState, clientId: lead.convertedClientId }
      }
      if (lead.convertedClientId) return finish('converted')
      if (lead.conversionState === 'requested') return finish('requested')
      assertNotArchived(lead)
      assertRevision(lead, dto.revision)
      const markingWon = lead.status !== 'won'
      if (markingWon) {
        if (!dto.markWon) throw new ApiError('INVALID_TRANSITION', 'Record the lead as Won before requesting conversion.')
        actor.authorize('lead.transition', lead)
        assertTransition(lead.status, 'won', actor.allows('lead.transition.skip', lead))
      }
      if (dto.existingClientId) await this.readClientInWorkspace(tx, actor.workspaceId, dto.existingClientId)

      if (markingWon) {
        writeActivity(tx, ctx, actor.workspaceId, leadId, activityActor, 'stage_changed', `Stage changed from ${lead.status} to won`,
          { from: lead.status, to: 'won', reason: 'Recorded with conversion request' })
        emitEvent(tx, this.store, actor.workspaceId, {
          type: 'lead.status_changed', leadId, origin, before: { status: lead.status }, after: { status: 'won' },
        }, ctx.now)
      }
      writeActivity(tx, ctx, actor.workspaceId, leadId, activityActor, 'conversion_requested', 'Conversion requested', { note: dto.note ?? null })
      this.audit.record(tx, actor.workspaceId, activityActor, { action: 'lead.conversion_requested', leadId })
      emitEvent(tx, this.store, actor.workspaceId, {
        type: 'lead.conversion_requested', leadId, origin, after: { requestedBy: actor.uid },
      }, ctx.now)
      writeLeadUpdate(tx, ctx, lead, {
        status: 'won',
        stageEnteredAt: markingWon ? ts(ctx.now) : lead.stageEnteredAt,
        stagesEntered: { ...lead.stagesEntered, won: lead.stagesEntered.won ?? ts(ctx.now) },
        conversionState: 'requested',
        conversionRequest: {
          requestedBy: actor.uid,
          requestedAt: ts(ctx.now),
          note: dto.note ?? null,
          client: dto.client ? { ...dto.client } : null,
          existingClientId: dto.existingClientId ?? null,
        },
        lastActivityAt: ts(ctx.now),
      }, origin)
      return finish('requested')
    }))
  }

  async decide(actor: Actor, leadId: string, dto: ConversionDecisionDto) {
    actor.require('lead.convert')
    if (dto.decision === 'approve') {
      const lead = await this.leads.load(actor, leadId)
      const request = lead.conversionRequest
      // The approver's values override the request one by one. A null Client link
      // means "create a new Client instead".
      const existingClientId = dto.existingClientId === undefined ? request?.existingClientId : dto.existingClientId
      return this.convert(actor, leadId, {
        existingClientId: existingClientId ?? undefined,
        client: { ...((request?.client as ClientDetailsDto | null) ?? {}), ...provided(dto.client) },
      }, { requireRequest: !lead.convertedClientId })
    }
    if (!dto.reason?.trim()) throw invalid('Give a reason for rejecting the request.', { reason: 'Required.' })
    return this.store.db.runTransaction(async (tx) => {
      const ctx: DomainContext = { store: this.store, settings: await this.settings.getInTx(tx, actor.workspaceId), now: this.clock.now() }
      await this.assertMembershipUnchanged(tx, actor)
      const lead = await readLead(tx, this.store, actor.workspaceId, leadId)
      actor.authorize('lead.convert', lead)
      assertWritable(lead)
      if (lead.conversionState !== 'requested' || !lead.conversionRequest) {
        throw new ApiError('CONFLICT', 'There is no pending conversion request for this lead.')
      }
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'conversion_decided', 'Conversion request rejected',
        { decision: 'reject', reason: dto.reason })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.conversion_rejected', leadId, details: { reason: dto.reason } })
      writeNotification(tx, this.store, actor.workspaceId, lead.conversionRequest.requestedBy, {
        kind: 'conversion_decided', title: 'Conversion request rejected', body: `${lead.company}: ${dto.reason}`, leadId,
      }, `rejected:${leadId}:${lead.revision}`, ctx.now)
      writeLeadUpdate(tx, ctx, lead, {
        conversionState: 'rejected',
        conversionRequest: { ...lead.conversionRequest, decidedBy: actor.uid, decidedAt: ts(ctx.now), decisionReason: dto.reason! },
        lastActivityAt: ts(ctx.now),
      }, actor.origin())
      return { leadId, conversionState: 'rejected', clientId: null }
    })
  }

  /** Existing Clients that may already represent this lead, for the converter to choose from. */
  async candidates(actor: Actor, leadId: string) {
    const lead: LeadRecord = await this.leads.load(actor, leadId)
    if (!actor.allows('lead.convert', lead) && !actor.allows('lead.convert.request', lead)) throw forbidden()
    const clients = this.store.clients().where('workspaceId', '==', actor.workspaceId)
    const queries = ([['email', lead.email], ['phone', lead.phone], ['company', lead.company]] as const)
      .filter(([, value]) => value)
      .map(([field, value]) => clients.where(field, '==', value).limit(10).get().then((s) => ({ field, docs: s.docs })))
    const found = new Map<string, Record<string, unknown> & { matchedOn: string[] }>()
    for (const { field, docs } of await Promise.all(queries)) {
      for (const doc of docs) {
        const entry = found.get(doc.id) ?? {
          id: doc.id,
          ...serialize<object>({ name: doc.get('name'), company: doc.get('company'), email: doc.get('email'), status: doc.get('status') }),
          matchedOn: [],
        }
        entry.matchedOn.push(field)
        found.set(doc.id, entry)
      }
    }
    const settings = await this.settings.get(actor.workspaceId)
    const { missing } = buildClientFields(lead, undefined)
    return {
      items: [...found.values()],
      missingFields: Object.keys(missing).map((k) => k.replace('client.', '')),
      defaults: settings.conversion,
      policyApproved: Boolean(settings.policyApprovals.onboardingDefaults),
    }
  }
}
