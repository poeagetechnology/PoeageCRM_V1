import { Injectable } from '@nestjs/common'
import { Transaction } from 'firebase-admin/firestore'
import { addBusinessMinutes } from '../common/calendar'
import { Clock } from '../common/clock'
import { ApiError } from '../common/errors'
import { stableId } from '../common/hash'
import { describeError } from '../common/logger'
import { ts } from '../common/serialize'
import { Store } from '../data/store'
import { enqueueJob } from '../jobs/enqueue'
import type { DomainEvent } from '../jobs/job.types'
import { AssignmentService } from '../leads/assignment.service'
import { buildClientFields, ConversionService } from '../leads/conversion.service'
import {
  createFollowUp, DomainContext, nextFollowUp, readPendingFollowUps, writeActivity, writeAssignment, writeLeadUpdate,
} from '../leads/lead-domain'
import { EventOrigin, FollowUpType, Lead, LeadRecord } from '../leads/lead.types'
import { writeNotification } from '../notifications/notify'
import type { ActivityActor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import { MembershipService } from '../workspace/membership.service'
import { evaluateConditions } from './conditions'
import { AutomationRun, MAX_CHAIN_DEPTH, RuleAction, RuleRecord, RunAction } from './rule.types'

interface ActionOutcome {
  status: 'success' | 'skipped'
  detail: string | null
}

@Injectable()
export class AutomationEngine {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly assignment: AssignmentService,
    private readonly conversion: ConversionService,
    private readonly clock: Clock,
  ) {}

  private runRef(workspaceId: string, runId: string) {
    return this.store.doc<AutomationRun>(workspaceId, 'leadAutomationRuns', runId)
  }

  /** Creates at most one run per rule version and event; delivering the event again is a no-op. */
  async handleEvent(event: DomainEvent): Promise<void> {
    const snap = await this.store.col(event.workspaceId, 'leadAutomationRules').where('trigger', '==', event.type).limit(100).get()
    for (const doc of snap.docs) {
      const rule: RuleRecord = { ...(doc.data() as Omit<RuleRecord, 'id'>), id: doc.id }
      if (!rule.enabled || rule.paused) continue
      await this.createRun(rule, event)
    }
  }

  private async createRun(rule: RuleRecord, event: DomainEvent) {
    const workspaceId = event.workspaceId
    const runId = stableId(workspaceId, rule.id, rule.version, event.id)
    const ref = this.runRef(workspaceId, runId)
    const counterRef = this.store.doc(workspaceId, 'leadCounters', stableId('rule', rule.id, event.leadId))

    await this.store.db.runTransaction(async (tx) => {
      const existing = await tx.get(ref)
      if (existing.exists) return
      const leadSnap = await tx.get(this.store.doc<Lead>(workspaceId, 'leads', event.leadId))
      const counter = await tx.get(counterRef)
      const lead = leadSnap.data()
      const now = this.clock.now()

      let skipReason: string | null = null
      if (event.origin.ruleChain.includes(rule.id)) skipReason = 'loop_guard_repeat'
      else if (event.origin.depth >= MAX_CHAIN_DEPTH) skipReason = 'loop_guard_depth'
      else if (!lead) skipReason = 'lead_missing'
      else if (lead.mergedIntoId) skipReason = 'lead_merged'
      else if (lead.archived) skipReason = 'lead_archived'
      else if (!evaluateConditions(rule.conditions, lead as unknown as Record<string, unknown>).every((r) => r.matched)) skipReason = 'conditions_not_met'
      else if (rule.limits.maxRunsPerLead !== null && (counter.get('count') ?? 0) >= rule.limits.maxRunsPerLead) skipReason = 'execution_limit_reached'
      else if (rule.limits.cooldownMinutes !== null && counter.exists
        && now.getTime() - counter.get('lastRunAt').toMillis() < rule.limits.cooldownMinutes * 60_000) skipReason = 'cooldown'

      const run: AutomationRun = {
        workspaceId,
        ruleId: rule.id,
        ruleVersion: rule.version,
        ruleName: rule.name,
        rule: { trigger: rule.trigger, conditions: rule.conditions, actions: rule.actions },
        leadId: event.leadId,
        eventId: event.id,
        eventType: event.type,
        idempotencyKey: runId,
        status: skipReason ? 'skipped' : 'pending',
        skipReason,
        attempts: 0,
        actions: rule.actions.map((a, index) => ({
          index, type: a.type, status: skipReason ? 'skipped' : 'pending', detail: skipReason, completedAt: null,
        })),
        origin: { ...event.origin },
        lastError: null,
        createdAt: ts(now),
        updatedAt: ts(now),
        finishedAt: skipReason ? ts(now) : null,
      }
      // The event's own values are needed later to detect that it has gone stale.
      tx.create(ref, { ...run, eventAfter: event.after } as AutomationRun)
      if (!skipReason) {
        tx.set(counterRef, { workspaceId, count: (counter.get('count') ?? 0) + 1, lastRunAt: ts(now) })
        enqueueJob(tx, this.store, workspaceId, 'rule_run', { runId }, { now, id: `run-${runId}` })
      }
    })
  }

  private childOrigin(run: AutomationRun, runId: string): EventOrigin {
    return {
      kind: 'automation',
      // The person whose action started the chain: their authority limits what it may do.
      actorId: run.origin.kind === 'user' || run.origin.kind === 'automation' ? run.origin.actorId : null,
      automationRunId: runId,
      depth: run.origin.depth + 1,
      ruleChain: [...run.origin.ruleChain, run.ruleId],
    }
  }

  /** Why the event that started this run no longer applies, if it does not. */
  private async staleReason(tx: Transaction, run: AutomationRun & { eventAfter?: any }, lead: Lead): Promise<string | null> {
    if (run.eventType === 'lead.sla_expired' && lead.firstResponseAt) return 'contact_already_recorded'
    if (run.eventType === 'lead.inactive' && lead.lastActivityAt.toDate().toISOString() !== run.eventAfter?.basisAt) return 'newer_activity'
    if (run.eventType === 'lead.follow_up_due' && run.eventAfter?.followUpId) {
      const followUp = await tx.get(this.store.doc(run.workspaceId, 'leadFollowUps', run.eventAfter.followUpId))
      if (followUp.get('status') !== 'pending' || followUp.get('scheduleVersion') !== run.eventAfter.scheduleVersion) {
        return 'follow_up_changed'
      }
    }
    return null
  }

  private async recipients(workspaceId: string, lead: Lead, target: string): Promise<string[]> {
    const [members, settings] = await Promise.all([this.members.list(workspaceId), this.settings.get(workspaceId)])
    const admins = members.filter((m) => m.role === 'admin').map((m) => m.uid)
    const teamLeads = settings.access.teams
      .filter((t) => lead.assignedTo && (t.memberIds.includes(lead.assignedTo) || t.leadIds.includes(lead.assignedTo)))
      .flatMap((t) => t.leadIds)
      .filter((id) => members.some((m) => m.uid === id))
    if (target === 'owner') return lead.assignedTo ? [lead.assignedTo] : admins
    if (target === 'team_lead') return teamLeads.length ? [...new Set(teamLeads)] : admins
    if (target === 'reviewers') return [...new Set([...admins, ...teamLeads])]
    return admins
  }

  private async executeAction(runId: string, run: AutomationRun, index: number): Promise<ActionOutcome> {
    const action: RuleAction = run.rule.actions[index]
    const { workspaceId, leadId } = run
    const effectIdFor = (actionIndex: number) => stableId(workspaceId, run.ruleId, run.ruleVersion, run.eventId, actionIndex)
    const effectId = effectIdFor(index)
    const effectRef = this.store.doc(workspaceId, 'leadAutomationEffects', effectId)
    const origin = this.childOrigin(run, runId)
    const automation: ActivityActor = { type: 'automation', id: runId, name: `Automation: ${run.ruleName}` }

    if (action.type === 'convert_or_request') return this.convertOrRequest(run, effectRef, origin, automation)

    const eligible = action.type === 'assign_owner' ? (await this.members.eligibleOwners(workspaceId)).map((m) => m.uid) : []
    const leadNow = (await this.store.doc<Lead>(workspaceId, 'leads', leadId).get()).data()
    const targets = action.type === 'notify' && leadNow ? await this.recipients(workspaceId, leadNow, action.params!.target!) : []

    return this.store.db.runTransaction(async (tx) => {
      const done = await tx.get(effectRef)
      if (done.exists) return { status: done.get('status'), detail: done.get('detail') } as ActionOutcome

      const settings = await this.settings.getInTx(tx, workspaceId)
      const ctx: DomainContext = { store: this.store, settings, now: this.clock.now() }
      const snap = await tx.get(this.store.doc<Lead>(workspaceId, 'leads', leadId))
      const data = snap.data()

      /** `wrote` records lead fields this action changed, for the run's later condition checks. */
      const finish = (outcome: ActionOutcome, wrote?: Partial<Lead>) => {
        tx.set(effectRef, {
          workspaceId, runId, ruleId: run.ruleId, leadId, actionIndex: index, ...outcome, ...(wrote ? { wrote } : {}), at: ts(ctx.now),
        })
        return outcome
      }
      const skip = (detail: string) => finish({ status: 'skipped', detail })

      if (!data || data.mergedIntoId) return skip('lead_unavailable')
      const lead: LeadRecord = { id: snap.id, ...data }
      if (lead.archived) return skip('lead_archived')
      // A condition that fails only because of this run's own change still holds.
      // The same field changed again by anyone else is checked as usual.
      const own: Record<string, unknown> = {}
      for (const [other, step] of run.rule.actions.entries()) {
        if (other === index || !['assign_owner', 'set_priority'].includes(step.type)) continue
        const effect = await tx.get(this.store.doc(workspaceId, 'leadAutomationEffects', effectIdFor(other)))
        Object.assign(own, effect.get('wrote'))
      }
      const current = lead as unknown as Record<string, unknown>
      const unmet = evaluateConditions(run.rule.conditions, current)
        .filter(({ condition: { field }, matched }) => !matched && !(field in own && current[field] === own[field]))
      if (unmet.length) return skip('conditions_no_longer_met')
      const stale = await this.staleReason(tx, run, lead)
      if (stale) return skip(stale)

      switch (action.type) {
        case 'assign_owner': {
          if (lead.assignedTo) return skip('already_assigned')
          const decision = await this.assignment.route(tx, workspaceId, settings, eligible, ctx.now)
          if (!decision.ownerId) return skip(`left_in_queue:${decision.reason}`)
          const pending = await readPendingFollowUps(tx, this.store, workspaceId, leadId)
          decision.commit()
          writeAssignment(tx, ctx, lead, decision.ownerId, pending, automation, origin, { reason: decision.reason })
          return finish({ status: 'success', detail: decision.reason }, { assignedTo: decision.ownerId })
        }
        case 'create_follow_up': {
          if (lead.status === 'lost' || lead.convertedClientId) return skip('lead_closed')
          const pending = await readPendingFollowUps(tx, this.store, workspaceId, leadId)
          const minutes = action.params!.dueInBusinessMinutes ?? 60
          const followUp = createFollowUp(tx, ctx, workspaceId, leadId, {
            id: effectId,
            type: action.params!.followUpType as FollowUpType,
            title: action.params!.title!,
            dueAt: minutes ? addBusinessMinutes(ctx.now, minutes, settings.calendar) : ctx.now,
            ownerId: lead.assignedTo,
          }, automation, origin)
          writeLeadUpdate(tx, ctx, lead, { ...nextFollowUp([...pending, followUp]), noFollowUpReason: null }, origin)
          return finish({ status: 'success', detail: 'follow_up_created' })
        }
        case 'set_priority': {
          if (lead.priority === action.params!.priority) return skip('priority_unchanged')
          writeActivity(tx, ctx, workspaceId, leadId, automation, 'automation', `Priority set to ${action.params!.priority}`)
          writeLeadUpdate(tx, ctx, lead, { priority: action.params!.priority! }, origin)
          return finish({ status: 'success', detail: action.params!.priority! }, { priority: action.params!.priority! })
        }
        case 'notify': {
          for (const userId of targets) {
            writeNotification(tx, this.store, workspaceId, userId, {
              kind: run.eventType === 'lead.sla_expired' ? 'sla_breach' : run.eventType === 'lead.duplicate_detected' ? 'duplicate' : 'automation',
              title: action.params!.message!, body: `${lead.name} · ${lead.company}`, leadId,
            }, effectId, ctx.now)
          }
          return targets.length ? finish({ status: 'success', detail: `notified:${targets.length}` }) : skip('no_recipient')
        }
        case 'record_sla_breach': {
          if (lead.slaBreachedAt) return skip('already_recorded')
          writeActivity(tx, ctx, workspaceId, leadId, automation, 'sla_breached', 'First-response SLA breached',
            { dueAt: lead.firstResponseDueAt?.toDate().toISOString() ?? null })
          writeLeadUpdate(tx, ctx, lead, { slaBreachedAt: ts(ctx.now) }, origin)
          return finish({ status: 'success', detail: 'breach_recorded' })
        }
        case 'add_note': {
          writeActivity(tx, ctx, workspaceId, leadId, automation, 'automation', action.params!.message!)
          return finish({ status: 'success', detail: 'note_added' })
        }
        default:
          return skip('unsupported_action')
      }
    })
  }

  /** The Won rule has exactly the authority of the person who recorded Won. */
  private async convertOrRequest(
    run: AutomationRun,
    effectRef: FirebaseFirestore.DocumentReference,
    origin: EventOrigin,
    automation: ActivityActor,
  ): Promise<ActionOutcome> {
    const previous = await effectRef.get()
    if (previous.exists) return { status: 'success', detail: previous.get('outcome') ?? 'done' }
    const lead = (await this.store.doc<Lead>(run.workspaceId, 'leads', run.leadId).get()).data()
    if (!lead || lead.archived || lead.mergedIntoId) return { status: 'skipped', detail: 'lead_unavailable' }
    if (lead.convertedClientId) return { status: 'skipped', detail: 'already_converted' }
    if (lead.status !== 'won') return { status: 'skipped', detail: 'no_longer_won' }
    const uid = origin.actorId
    const actor = uid ? await this.members.actorFor(run.workspaceId, { uid, email: '', name: 'Automation' }) : null
    if (!actor) return { status: 'skipped', detail: 'no_authorized_originator' }
    const record = { ...lead, id: run.leadId }
    const effect = { ref: effectRef, data: { workspaceId: run.workspaceId, runId: effectRef.id, leadId: run.leadId, status: 'success' } }
    const options = { effect, activityActor: automation, origin }
    try {
      if (actor.allows('lead.convert', record) && !Object.keys(buildClientFields(lead, undefined).missing).length) {
        await this.conversion.convert(actor, run.leadId, {}, options)
        return { status: 'success', detail: 'converted' }
      }
      if (actor.allows('lead.convert.request', record)) {
        await this.conversion.requestConversion(actor, run.leadId, {}, options)
        return { status: 'success', detail: 'conversion_requested' }
      }
    } catch (error) {
      // A permanent policy refusal is a skip; anything else is retried.
      if (error instanceof ApiError && ['FORBIDDEN', 'NOT_FOUND', 'VALIDATION_ERROR'].includes(error.code)) {
        return { status: 'skipped', detail: error.code.toLowerCase() }
      }
      throw error
    }
    return { status: 'skipped', detail: 'originator_not_authorized' }
  }

  private summarize(actions: RunAction[]): AutomationRun['status'] {
    if (actions.some((a) => a.status === 'pending' || a.status === 'scheduled')) return 'pending'
    if (actions.some((a) => a.status === 'failed')) return 'failed'
    return actions.some((a) => a.status === 'success') ? 'success' : 'skipped'
  }

  /** Runs every unfinished action. `onlyIndex` runs a delayed action when it falls due. */
  async executeRun(workspaceId: string, runId: string, onlyIndex?: number): Promise<void> {
    const ref = this.runRef(workspaceId, runId)
    const run = (await ref.get()).data()
    if (!run || run.status === 'success' || run.status === 'skipped') return
    const ruleSnap = await this.store.doc(workspaceId, 'leadAutomationRules', run.ruleId).get()
    const suppressed = !ruleSnap.exists ? 'rule_removed'
      : !ruleSnap.get('enabled') ? 'rule_disabled'
        : ruleSnap.get('paused') ? 'rule_paused'
          : ruleSnap.get('version') !== run.ruleVersion ? 'rule_version_superseded' : null

    const actions = run.actions.map((a) => ({ ...a }))
    const save = async (extra: Partial<AutomationRun> = {}) => {
      const status = extra.status ?? this.summarize(actions)
      await ref.update({
        actions, status, updatedAt: ts(this.clock.now()),
        finishedAt: status === 'success' || status === 'skipped' || status === 'failed' ? ts(this.clock.now()) : null,
        ...extra,
      })
    }

    for (const state of actions) {
      if (state.status === 'success' || state.status === 'skipped') continue
      if (onlyIndex !== undefined ? state.index !== onlyIndex : state.status === 'scheduled') continue
      if (suppressed) {
        Object.assign(state, { status: 'skipped', detail: suppressed, completedAt: ts(this.clock.now()) })
        continue
      }
      const delay = run.rule.actions[state.index].delayBusinessMinutes
      if (delay && onlyIndex === undefined) {
        const settings = await this.settings.get(workspaceId)
        const now = this.clock.now()
        const batch = this.store.db.batch()
        enqueueJob(batch, this.store, workspaceId, 'rule_action', { runId, index: state.index },
          { now, dueAt: addBusinessMinutes(now, delay, settings.calendar), id: `action-${runId}-${state.index}` })
        await batch.commit()
        state.status = 'scheduled'
        continue
      }
      try {
        const outcome = await this.executeAction(runId, run, state.index)
        Object.assign(state, { status: outcome.status, detail: outcome.detail, completedAt: ts(this.clock.now()) })
        await save()
      } catch (error) {
        await save({ status: 'retrying', lastError: describeError(error), attempts: run.attempts + 1 })
        throw error
      }
    }
    await save({ lastError: null })
  }

  /** Called when a run's job exhausts its retries. */
  async markFailed(workspaceId: string, runId: string, reason: string) {
    const ref = this.runRef(workspaceId, runId)
    const run = (await ref.get()).data()
    if (!run) return
    const now = this.clock.now()
    await ref.update({
      status: 'failed',
      lastError: reason,
      actions: run.actions.map((a) => (a.status === 'success' || a.status === 'skipped' ? a : { ...a, status: 'failed' })),
      updatedAt: ts(now),
      finishedAt: ts(now),
    })
    const admins = (await this.members.list(workspaceId)).filter((m) => m.role === 'admin')
    const batch = this.store.db.batch()
    for (const admin of admins) {
      writeNotification(batch, this.store, workspaceId, admin.uid, {
        kind: 'automation_failure', title: `Automation failed: ${run.ruleName}`, body: 'Open the run history to review and replay it.',
        leadId: run.leadId,
      }, `failed:${runId}`, now)
    }
    await batch.commit()
  }
}
