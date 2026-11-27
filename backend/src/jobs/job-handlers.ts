import { Injectable } from '@nestjs/common'
import { AdvancedService } from '../advanced/advanced.service'
import { SequencesService } from '../advanced/sequences.service'
import { AutomationEngine } from '../automation/engine'
import { Clock } from '../common/clock'
import { DraftsService } from '../comms/drafts.service'
import { InboundService } from '../comms/inbound.service'
import { Store } from '../data/store'
import { ImportsService } from '../imports/imports.service'
import { DuplicatesService } from '../leads/duplicates.service'
import { FollowUp, isOpenStage, Lead } from '../leads/lead.types'
import { NotificationInput, writeNotification } from '../notifications/notify'
import { SettingsService } from '../settings/settings.service'
import { MembershipService } from '../workspace/membership.service'
import { emitEvent } from './enqueue'
import type { DomainEvent, Job } from './job.types'
import { MaintenanceService } from './maintenance.service'

/** A handler may ask for the same job to run again to continue a batch. */
export type HandlerResult = void | { again: Record<string, unknown> }

@Injectable()
export class JobHandlers {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly engine: AutomationEngine,
    private readonly duplicates: DuplicatesService,
    private readonly imports: ImportsService,
    private readonly drafts: DraftsService,
    private readonly inbound: InboundService,
    private readonly sequences: SequencesService,
    private readonly advanced: AdvancedService,
    private readonly maintenance: MaintenanceService,
    private readonly clock: Clock,
  ) {}

  async run(job: Job): Promise<HandlerResult> {
    const ws = job.workspaceId
    const p = job.payload
    switch (job.kind) {
      case 'event': return this.event(p.event as DomainEvent)
      case 'rule_run': return this.engine.executeRun(ws, p.runId)
      case 'rule_action': return this.engine.executeRun(ws, p.runId, p.index)
      case 'follow_up_due': return this.followUpReminder(ws, p, 'lead.follow_up_due', 'due')
      case 'follow_up_overdue': return this.followUpReminder(ws, p, 'lead.follow_up_overdue', 'overdue')
      case 'sla_check': return this.slaCheck(ws, p.leadId)
      case 'inactivity_check': return this.inactivityCheck(ws, p.leadId, p.basisAt)
      case 'merge_batch': {
        const done = await this.duplicates.processMerge(ws, p.mergeId, 25)
        return done ? undefined : { again: p }
      }
      case 'import_commit': return (await this.imports.process(ws, p.importId)) === 'more' ? { again: p } : undefined
      case 'delivery_send': return this.drafts.deliver(ws, p.deliveryId)
      case 'bulk_run': return this.advanced.bulkProcess(ws, p.bulkId)
      case 'sequence_step': return this.sequences.step(ws, p.enrollmentId, p.run, p.step)
      case 'scheduled_research': return this.advanced.runSchedule(ws, p.scheduleId, p.run)
      case 'digest': return this.inbound.dailyDigest(ws, p.userId)
      case 'rescore': {
        const next = await this.maintenance.rescore(ws, p.afterId ?? null)
        return next ? { again: { ...p, afterId: next } } : undefined
      }
      default: throw new Error(`Unknown job kind ${job.kind}`)
    }
  }

  /** Records the permanent failure where an operator will see it. */
  async onDead(job: Job, reason: string) {
    const ws = job.workspaceId
    if (job.kind === 'rule_run' || job.kind === 'rule_action') await this.engine.markFailed(ws, job.payload.runId, reason)
    if (job.kind === 'import_commit') await this.imports.markFailed(ws, job.payload.importId, reason)
    if (job.kind === 'bulk_run') await this.store.doc(ws, 'leadBulkJobs', job.payload.bulkId).update({ state: 'failed' })
  }

  private async notify(workspaceId: string, userIds: (string | null | undefined)[], input: NotificationInput, dedupeKey: string) {
    const unique = [...new Set(userIds.filter((u): u is string => Boolean(u)))]
    if (!unique.length) return
    const batch = this.store.db.batch()
    for (const userId of unique) writeNotification(batch, this.store, workspaceId, userId, input, dedupeKey, this.clock.now())
    await batch.commit()
  }

  private async lead(workspaceId: string, leadId: string) {
    return (await this.store.doc<Lead>(workspaceId, 'leads', leadId).get()).data()
  }

  /** Built-in notifications and sequence stops, then the configured rules. */
  private async event(event: DomainEvent) {
    const ws = event.workspaceId
    const lead = await this.lead(ws, event.leadId)
    if (lead) {
      const label = `${lead.name} · ${lead.company}`
      const actor = event.origin.kind === 'user' ? event.origin.actorId : null
      const send = (users: (string | null | undefined)[], kind: NotificationInput['kind'], title: string) =>
        this.notify(ws, users, { kind, title, body: label, leadId: event.leadId }, `${event.id}:${kind}`)

      if (event.type === 'lead.assigned') {
        const owner = event.after?.assignedTo as string | null
        if (owner && owner !== actor) {
          await send([owner], 'assignment', 'A lead was assigned to you')
          await this.inbound.assignmentEmail(ws, owner, event.leadId, event.id)
        }
      }
      if (event.type === 'lead.status_changed' && lead.assignedTo !== actor) {
        await send([lead.assignedTo], 'stage_change', `Stage changed to ${event.after?.status}`)
      }
      if (event.type === 'lead.follow_up_due') await send([(event.after?.ownerId as string) ?? lead.assignedTo], 'follow_up_due', 'Follow-up is due')
      if (event.type === 'lead.follow_up_overdue') await send([(event.after?.ownerId as string) ?? lead.assignedTo], 'follow_up_overdue', 'Follow-up is overdue')
      if (event.type === 'lead.conversion_requested') {
        const settings = await this.settings.get(ws)
        const approvers = (await this.members.list(ws))
          .filter((m) => m.role === 'admin' || (settings.access.grants[m.uid] ?? []).some((g) => g.permission === 'lead.convert'))
        await send(approvers.map((m) => m.uid).filter((u) => u !== actor), 'conversion_requested', 'Conversion approval needed')
      }
      if (event.type === 'lead.customer_replied') await this.sequences.stopFor(ws, event.leadId, 'reply')
      if (event.type === 'lead.opted_out') await this.sequences.stopFor(ws, event.leadId, 'opt_out')
      if (event.type === 'lead.converted' || !isOpenStage(lead.status)) await this.sequences.stopFor(ws, event.leadId, 'closure')
    }
    await this.engine.handleEvent(event)
  }

  /** Fires only if the follow-up is still pending on the same schedule. */
  private async followUpReminder(workspaceId: string, payload: Record<string, any>, type: 'lead.follow_up_due' | 'lead.follow_up_overdue', prefix: string) {
    await this.store.db.runTransaction(async (tx) => {
      const snap = await tx.get(this.store.doc<FollowUp>(workspaceId, 'leadFollowUps', payload.followUpId))
      const followUp = snap.data()
      if (!followUp || followUp.status !== 'pending' || followUp.scheduleVersion !== payload.scheduleVersion || followUp.leadId !== payload.leadId) return
      const lead = (await tx.get(this.store.doc<Lead>(workspaceId, 'leads', followUp.leadId))).data()
      if (!lead || lead.archived || lead.mergedIntoId) return
      emitEvent(tx, this.store, workspaceId, {
        id: `${prefix}-${snap.id}-${followUp.scheduleVersion}`, type, leadId: followUp.leadId,
        // Carries the chain that created the follow-up, so rules cannot feed themselves.
        origin: followUp.origin,
        after: { followUpId: snap.id, scheduleVersion: followUp.scheduleVersion, followUpType: followUp.type, ownerId: followUp.ownerId },
      }, this.clock.now())
    })
  }

  private async slaCheck(workspaceId: string, leadId: string) {
    await this.store.db.runTransaction(async (tx) => {
      const lead = (await tx.get(this.store.doc<Lead>(workspaceId, 'leads', leadId))).data()
      // Rechecked at the moment it falls due.
      if (!lead || lead.archived || lead.mergedIntoId || !isOpenStage(lead.status) || lead.firstResponseAt) return
      emitEvent(tx, this.store, workspaceId, {
        id: `sla-${leadId}`, type: 'lead.sla_expired', leadId,
        origin: { kind: 'system', actorId: null, depth: 0, ruleChain: [] },
        after: { dueAt: lead.firstResponseDueAt?.toDate().toISOString() ?? null },
      }, this.clock.now())
    })
  }

  private async inactivityCheck(workspaceId: string, leadId: string, basisAt: string) {
    await this.store.db.runTransaction(async (tx) => {
      const lead = (await tx.get(this.store.doc<Lead>(workspaceId, 'leads', leadId))).data()
      if (!lead || lead.archived || lead.mergedIntoId || !isOpenStage(lead.status)) return
      if (lead.lastActivityAt.toDate().toISOString() !== basisAt) return // newer activity cancels it
      emitEvent(tx, this.store, workspaceId, {
        id: `inactive-${leadId}-${Date.parse(basisAt)}`, type: 'lead.inactive', leadId,
        origin: { kind: 'system', actorId: null, depth: 0, ruleChain: [] }, after: { basisAt },
      }, this.clock.now())
    })
  }
}
