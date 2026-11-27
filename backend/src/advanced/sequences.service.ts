import { Injectable } from '@nestjs/common'
import { AuditService } from '../audit/audit.service'
import { addBusinessMinutes } from '../common/calendar'
import { Clock } from '../common/clock'
import { ApiError, invalid, notFound } from '../common/errors'
import { stableId } from '../common/hash'
import { serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import { enqueueJob } from '../jobs/enqueue'
import {
  assertNotArchived, createFollowUp, DomainContext, nextFollowUp, readLead, readLeadForWrite, readPendingFollowUps,
  writeActivity, writeLeadUpdate,
} from '../leads/lead-domain'
import { FollowUpType, FOLLOW_UP_TYPES, isOpenStage, Lead } from '../leads/lead.types'
import { LeadsService } from '../leads/leads.service'
import type { Actor, ActivityActor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import type { SequenceDto } from './advanced.dto'

export interface SequenceStep {
  delayBusinessMinutes: number
  type: FollowUpType
  title: string
  /** Creates a draft that still needs human approval before it can be sent. */
  draft?: { channel: 'email' | 'whatsapp'; subject?: string; body: string; templateName?: string }
}

export type StopReason = 'reply' | 'opt_out' | 'closure' | 'cancelled' | 'lead_unavailable' | 'sequence_disabled'

const SEQUENCE_ACTOR: ActivityActor = { type: 'automation', id: null, name: 'Sequence' }

@Injectable()
export class SequencesService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private async enabled(workspaceId: string) {
    const settings = await this.settings.get(workspaceId)
    this.settings.requireFeature(settings, 'sequences')
    return settings
  }

  async list(actor: Actor) {
    actor.require('lead.read')
    const snap = await this.store.col(actor.workspaceId, 'leadSequences').limit(100).get()
    return { items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })) }
  }

  private validate(dto: SequenceDto): SequenceStep[] {
    const steps = dto.steps as unknown as SequenceStep[]
    if (!steps.length || steps.length > 12) throw invalid('A sequence needs 1-12 steps.')
    for (const s of steps) {
      if (!FOLLOW_UP_TYPES.includes(s?.type) || !s.title?.trim()) throw invalid('Every step needs a type and a title.')
      if (!Number.isInteger(s.delayBusinessMinutes) || s.delayBusinessMinutes < 0 || s.delayBusinessMinutes > 100_000) {
        throw invalid('Step delays must be 0-100000 business minutes.')
      }
      if (s.draft && (!['email', 'whatsapp'].includes(s.draft.channel) || !s.draft.body?.trim())) throw invalid('A step draft needs a channel and a body.')
    }
    return steps
  }

  /** Editing creates a new version; running enrollments keep the version they started with. */
  async save(actor: Actor, dto: SequenceDto, id?: string) {
    actor.require('sequence.manage')
    await this.enabled(actor.workspaceId)
    const steps = this.validate(dto)
    const ref = id ? this.store.doc(actor.workspaceId, 'leadSequences', id) : this.store.col(actor.workspaceId, 'leadSequences').doc()
    const existing = await ref.get()
    if (id && !existing.exists) throw notFound('Sequence')
    const sequence = {
      workspaceId: actor.workspaceId, name: dto.name, steps, active: dto.active ?? true,
      stopOnReply: dto.stopOnReply ?? true, stopOnClosure: dto.stopOnClosure ?? true,
      version: (existing.get('version') ?? 0) + 1, updatedBy: actor.uid, updatedAt: ts(this.clock.now()),
    }
    const batch = this.store.db.batch()
    batch.set(ref, sequence)
    batch.set(ref.collection('versions').doc(String(sequence.version)), sequence)
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'sequence.saved', details: { id: ref.id, version: sequence.version } })
    await batch.commit()
    return serialize<any>({ id: ref.id, ...sequence })
  }

  async enrollments(actor: Actor, leadId: string) {
    await this.leads.load(actor, leadId)
    const snap = await this.store.col(actor.workspaceId, 'leadEnrollments').where('leadId', '==', leadId).limit(50).get()
    return { items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })) }
  }

  /** Enrollment is always an explicit human decision. */
  async enroll(actor: Actor, leadId: string, sequenceId: string) {
    const settings = await this.enabled(actor.workspaceId)
    const id = stableId(leadId, sequenceId)
    await this.store.db.runTransaction(async (tx) => {
      const ctx: DomainContext = { store: this.store, settings, now: this.clock.now() }
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'sequence.enroll')
      assertNotArchived(lead)
      if (!isOpenStage(lead.status)) throw new ApiError('CONFLICT', 'Only open leads can be enrolled.')
      const sequence = await tx.get(this.store.doc(actor.workspaceId, 'leadSequences', sequenceId))
      if (!sequence.exists || !sequence.get('active')) throw notFound('Sequence')
      const ref = this.store.doc(actor.workspaceId, 'leadEnrollments', id)
      const existing = await tx.get(ref)
      if (existing.get('status') === 'active') return
      const steps = sequence.get('steps') as SequenceStep[]
      for (const step of steps) {
        if (step.draft && lead.consent[step.draft.channel].status === 'opted_out') {
          throw new ApiError('SUPPRESSED', `The contact opted out of ${step.draft.channel}.`)
        }
      }
      const run = (existing.get('run') ?? 0) + 1
      tx.set(ref, {
        workspaceId: actor.workspaceId, leadId, sequenceId, sequenceName: sequence.get('name'), sequenceVersion: sequence.get('version'),
        steps, stopOnReply: sequence.get('stopOnReply'), stopOnClosure: sequence.get('stopOnClosure'),
        status: 'active', run, nextStep: 0, stopReason: null, enrolledBy: actor.uid, createdAt: ts(ctx.now), updatedAt: ts(ctx.now),
      })
      enqueueJob(tx, this.store, actor.workspaceId, 'sequence_step', { enrollmentId: id, run, step: 0 },
        { now: ctx.now, dueAt: steps[0].delayBusinessMinutes ? addBusinessMinutes(ctx.now, steps[0].delayBusinessMinutes, settings.calendar) : ctx.now, id: `seq-${id}-${run}-0` })
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'automation', `Enrolled in sequence ${sequence.get('name')}`, { enrollmentId: id })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'sequence.enrolled', leadId, details: { sequenceId } })
    })
    return this.enrollments(actor, leadId)
  }

  async cancel(actor: Actor, enrollmentId: string) {
    const ref = this.store.doc(actor.workspaceId, 'leadEnrollments', enrollmentId)
    const snap = await ref.get()
    if (!snap.exists) throw notFound('Enrollment')
    const lead = await this.leads.load(actor, snap.get('leadId'))
    actor.authorize('sequence.enroll', lead)
    if (snap.get('status') === 'active') await ref.update({ status: 'cancelled', stopReason: 'cancelled', updatedAt: ts(this.clock.now()) })
    return this.enrollments(actor, lead.id)
  }

  /** Called for replies, opt-outs and closure. */
  async stopFor(workspaceId: string, leadId: string, reason: StopReason) {
    const snap = await this.store.col(workspaceId, 'leadEnrollments').where('leadId', '==', leadId).where('status', '==', 'active').limit(20).get()
    for (const doc of snap.docs) {
      if (reason === 'reply' && !doc.get('stopOnReply')) continue
      if (reason === 'closure' && !doc.get('stopOnClosure')) continue
      await doc.ref.update({ status: 'cancelled', stopReason: reason, updatedAt: ts(this.clock.now()) })
    }
  }

  async step(workspaceId: string, enrollmentId: string, run: number, index: number) {
    const ref = this.store.doc(workspaceId, 'leadEnrollments', enrollmentId)
    await this.store.db.runTransaction(async (tx) => {
      const settings = await this.settings.getInTx(tx, workspaceId)
      const ctx: DomainContext = { store: this.store, settings, now: this.clock.now() }
      const enrollment = await tx.get(ref)
      if (!enrollment.exists || enrollment.get('status') !== 'active' || enrollment.get('run') !== run || enrollment.get('nextStep') !== index) return
      const stop = (stopReason: StopReason) => tx.update(ref, { status: 'cancelled', stopReason, updatedAt: ts(ctx.now) })
      if (!settings.features.sequences) return stop('sequence_disabled')
      const leadSnap = await tx.get(this.store.doc<Lead>(workspaceId, 'leads', enrollment.get('leadId')))
      if (!leadSnap.exists || leadSnap.data()!.archived || leadSnap.data()!.mergedIntoId) return stop('lead_unavailable')
      const lead = await readLead(tx, this.store, workspaceId, leadSnap.id)
      if (!isOpenStage(lead.status) && enrollment.get('stopOnClosure')) return stop('closure')
      const steps = enrollment.get('steps') as SequenceStep[]
      const step = steps[index]
      if (step.draft && lead.consent[step.draft.channel].status === 'opted_out') return stop('opt_out')
      const pending = await readPendingFollowUps(tx, this.store, workspaceId, lead.id)

      const followUp = createFollowUp(tx, ctx, workspaceId, lead.id, {
        id: stableId(enrollmentId, run, index), type: step.type, title: step.title, dueAt: ctx.now, ownerId: lead.assignedTo,
      }, SEQUENCE_ACTOR, { kind: 'system', actorId: null, depth: 1, ruleChain: [`sequence:${enrollmentId}`] })
      if (step.draft) {
        tx.set(this.store.doc(workspaceId, 'leadDrafts', stableId('seq', enrollmentId, run, index)), {
          workspaceId, leadId: lead.id, channel: step.draft.channel, subject: step.draft.subject ?? null, body: step.draft.body,
          templateName: step.draft.templateName ?? null, version: 1, history: [], generatedBy: { type: 'human' }, status: 'draft',
          approval: null, createdBy: enrollment.get('enrolledBy'), createdAt: ts(ctx.now), updatedAt: ts(ctx.now),
        })
      }
      writeLeadUpdate(tx, ctx, lead, nextFollowUp([...pending, followUp]), { kind: 'system', actorId: null, depth: 1, ruleChain: [] })

      const next = index + 1
      if (next >= steps.length) {
        tx.update(ref, { status: 'completed', nextStep: next, updatedAt: ts(ctx.now) })
      } else {
        tx.update(ref, { nextStep: next, updatedAt: ts(ctx.now) })
        enqueueJob(tx, this.store, workspaceId, 'sequence_step', { enrollmentId, run, step: next },
          { now: ctx.now, dueAt: addBusinessMinutes(ctx.now, Math.max(1, steps[next].delayBusinessMinutes), settings.calendar), id: `seq-${enrollmentId}-${run}-${next}` })
      }
    })
  }

  /** Proposes next steps from stage and permission. The user decides whether to enroll. */
  async recommendations(actor: Actor, leadId: string) {
    const lead = await this.leads.load(actor, leadId)
    const settings = await this.settings.get(actor.workspaceId)
    this.settings.requireFeature(settings, 'recommendations')
    const permitted = (['email', 'whatsapp', 'phone'] as const).filter((c) => {
      const status = lead.consent[c].status
      if (status === 'opted_out') return false
      if (c === 'whatsapp') return status === 'granted'
      if (c === 'email') return !settings.channels.email.requireOptIn || status === 'granted'
      return true
    })
    const channel = lead.preferredChannel && permitted.includes(lead.preferredChannel) ? lead.preferredChannel : permitted[0] ?? null
    const nextStep: Record<string, string> = {
      new: 'Make the first contact', contacted: 'Qualify need, fit, authority, budget and timing', qualified: 'Prepare and share an offer',
      proposal: 'Follow up and agree a decision date', negotiation: 'Resolve objections and confirm commitment',
      nurture: 'Share something relevant when it is permitted', won: 'Complete conversion and onboarding', lost: 'No further action',
    }
    const sequences = settings.features.sequences && isOpenStage(lead.status) ? (await this.list(actor)).items : []
    return {
      stage: lead.status,
      nextStep: nextStep[lead.status],
      suggestedChannel: channel,
      reason: channel ? `${channel} is permitted${lead.preferredChannel === channel ? ' and preferred' : ''}.` : 'No channel is currently permitted.',
      sequences: sequences.filter((s: any) => s.active && s.steps.every((step: SequenceStep) => !step.draft || permitted.includes(step.draft.channel)))
        .map((s: any) => ({ id: s.id, name: s.name, steps: s.steps.length })),
      requiresApproval: true,
    }
  }
}
