import { Injectable } from '@nestjs/common'
import { AuditService } from '../audit/audit.service'
import { Clock } from '../common/clock'
import { ApiError, invalid, notFound } from '../common/errors'
import { provided } from '../common/partial'
import { DEFAULT_PAGE_SIZE, pageQueries } from '../common/pagination'
import { serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import { enqueueJob } from '../jobs/enqueue'
import { LeadsService } from '../leads/leads.service'
import type { Actor } from '../policy/actor'
import { evaluateConditions, validateRuleDefinition } from './conditions'
import { MAX_CHAIN_DEPTH, AutomationRule } from './rule.types'
import { CreateRuleDto, RunListDto, SimulateDto, UpdateRuleDto } from './rules.dto'
import { STARTER_RULES } from './starter-rules'

const NO_LIMITS = { maxRunsPerLead: null, cooldownMinutes: null }

@Injectable()
export class RulesService {
  constructor(
    private readonly store: Store,
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private col(workspaceId: string) {
    return this.store.col(workspaceId, 'leadAutomationRules')
  }

  async list(actor: Actor) {
    actor.require('automation.read')
    const snap = await this.col(actor.workspaceId).limit(200).get()
    return {
      items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name)),
      starters: STARTER_RULES.map((s) => ({ starterKey: s.starterKey, name: s.name, installed: snap.docs.some((d) => d.get('starterKey') === s.starterKey) })),
    }
  }

  private async write(actor: Actor, id: string, rule: AutomationRule, action: string, newVersion: boolean) {
    const ref = this.col(actor.workspaceId).doc(id)
    const batch = this.store.db.batch()
    batch.set(ref, rule)
    // Every version is retained so historical runs remain explainable.
    if (newVersion) batch.set(ref.collection('versions').doc(String(rule.version)), rule)
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), {
      action, details: { ruleId: id, version: rule.version, enabled: rule.enabled, paused: rule.paused },
    })
    await batch.commit()
    return serialize({ id, ...rule })
  }

  private build(actor: Actor, input: Partial<AutomationRule>): AutomationRule {
    const now = ts(this.clock.now())
    return {
      workspaceId: actor.workspaceId,
      name: input.name!,
      description: input.description ?? '',
      trigger: input.trigger!,
      conditions: input.conditions ?? [],
      actions: input.actions!,
      enabled: input.enabled ?? false,
      paused: false,
      version: 1,
      limits: { ...NO_LIMITS, ...(input.limits ?? {}) },
      starterKey: input.starterKey ?? null,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    }
  }

  async create(actor: Actor, dto: CreateRuleDto) {
    actor.require('automation.edit')
    const rule = this.build(actor, dto as Partial<AutomationRule>)
    validateRuleDefinition(rule)
    return this.write(actor, this.col(actor.workspaceId).doc().id, rule, 'automation.rule_created', true)
  }

  async installStarters(actor: Actor) {
    actor.require('automation.edit')
    for (const starter of STARTER_RULES) {
      const id = `starter-${starter.starterKey}`
      if ((await this.col(actor.workspaceId).doc(id).get()).exists) continue
      await this.write(actor, id, this.build(actor, { ...starter, enabled: false }), 'automation.starter_installed', true)
    }
    return this.list(actor)
  }

  async update(actor: Actor, id: string, dto: UpdateRuleDto) {
    actor.require('automation.edit')
    const snap = await this.col(actor.workspaceId).doc(id).get()
    if (!snap.exists) throw notFound('Rule')
    const current = snap.data() as AutomationRule
    if (dto.version !== undefined && dto.version !== current.version) {
      throw new ApiError('REVISION_CONFLICT', 'This rule was edited by someone else. Reload it.', { currentVersion: current.version })
    }
    const { version: _version, ...rest } = dto
    const changes = provided(rest) as Partial<AutomationRule>
    if (changes.description === null) changes.description = ''
    const next: AutomationRule = {
      ...current,
      ...changes,
      limits: changes.limits ? { ...current.limits, ...changes.limits } : current.limits,
      updatedBy: actor.uid,
      updatedAt: ts(this.clock.now()),
    }
    const definition = (r: AutomationRule) => JSON.stringify([r.trigger, r.conditions, r.actions, r.limits])
    const changed = definition(current) !== definition(next)
    if (changed) next.version = current.version + 1
    validateRuleDefinition(next)
    return this.write(actor, id, next, 'automation.rule_updated', changed)
  }

  async versions(actor: Actor, id: string) {
    actor.require('automation.read')
    const ref = this.col(actor.workspaceId).doc(id)
    if (!(await ref.get()).exists) throw notFound('Rule')
    const snap = await ref.collection('versions').limit(100).get()
    return { items: snap.docs.map((d) => serialize<any>(d.data())).sort((a, b) => b.version - a.version) }
  }

  /** Reads only: reports what would happen without creating runs, jobs or any change. */
  async simulate(actor: Actor, dto: SimulateDto) {
    actor.require('automation.read')
    let rule: Pick<AutomationRule, 'trigger' | 'conditions' | 'actions' | 'limits'> & { enabled?: boolean; paused?: boolean }
    if (dto.ruleId) {
      const snap = await this.col(actor.workspaceId).doc(dto.ruleId).get()
      if (!snap.exists) throw notFound('Rule')
      rule = snap.data() as AutomationRule
    } else {
      if (!dto.definition) throw invalid('Provide a rule or a rule definition.')
      const d = dto.definition
      rule = { trigger: d.trigger as AutomationRule['trigger'], conditions: (d.conditions ?? []) as never, actions: d.actions as never, limits: { ...NO_LIMITS, ...(d.limits ?? {}) } }
      validateRuleDefinition(rule)
    }
    const lead = await this.leads.load(actor, dto.leadId)
    const results = evaluateConditions(rule.conditions, lead as unknown as Record<string, unknown>)
    const blockers = [
      ...(lead.archived ? ['The lead is archived.'] : []),
      ...(lead.mergedIntoId ? ['The lead was merged.'] : []),
      ...(rule.enabled === false ? ['The rule is currently disabled.'] : []),
      ...(rule.paused ? ['The rule is currently paused.'] : []),
    ]
    const wouldRun = results.every((r) => r.matched) && !lead.archived && !lead.mergedIntoId
    return {
      trigger: rule.trigger,
      leadId: lead.id,
      conditions: results,
      wouldRun,
      blockers,
      actions: wouldRun ? rule.actions : [],
      maxChainDepth: MAX_CHAIN_DEPTH,
      sideEffects: 'none' as const,
    }
  }

  async runs(actor: Actor, query: RunListDto) {
    actor.require('automation.read')
    let q: FirebaseFirestore.Query = this.store.col(actor.workspaceId, 'leadAutomationRuns')
    if (query.status) q = q.where('status', '==', query.status)
    if (query.ruleId) q = q.where('ruleId', '==', query.ruleId)
    if (query.leadId) q = q.where('leadId', '==', query.leadId)
    const page = await pageQueries([q], { field: 'createdAt', direction: 'desc' }, query.cursor, query.pageSize ?? DEFAULT_PAGE_SIZE)
    return {
      ...page,
      items: page.items.map((d) => {
        const { eventAfter: _eventAfter, ...data } = d.data()
        return serialize({ id: d.id, ...data })
      }),
    }
  }

  /** Re-runs only unfinished actions; completed effects are protected by their markers. */
  async replay(actor: Actor, runId: string) {
    actor.require('automation.replay')
    const ref = this.store.doc(actor.workspaceId, 'leadAutomationRuns', runId)
    await this.store.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists) throw notFound('Run')
      if (snap.get('status') !== 'failed') throw new ApiError('CONFLICT', 'Only a failed run can be replayed.')
      const now = this.clock.now()
      const actions = (snap.get('actions') as { status: string }[]).map((a) => (a.status === 'failed' ? { ...a, status: 'pending', detail: null } : a))
      tx.update(ref, { status: 'pending', actions, lastError: null, finishedAt: null, updatedAt: ts(now) })
      enqueueJob(tx, this.store, actor.workspaceId, 'rule_run', { runId }, { now, id: `run-${runId}` })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'automation.run_replayed', leadId: snap.get('leadId'), details: { runId } })
    })
    return { id: runId, status: 'pending' }
  }

  async health(actor: Actor) {
    actor.require('automation.read')
    const jobs = this.store.col(actor.workspaceId, 'leadJobs')
    const runs = this.store.col(actor.workspaceId, 'leadAutomationRuns')
    const now = this.clock.now()
    const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count
    const [overdue, retrying, dead, deadJobs, rules, success, skipped, failed, retryingRuns] = await Promise.all([
      jobs.where('state', '==', 'pending').where('dueAt', '<=', ts(now)).orderBy('dueAt', 'asc').limit(1).get(),
      count(jobs.where('state', '==', 'pending').where('attempts', '>', 0)),
      count(jobs.where('state', '==', 'dead')),
      jobs.where('state', '==', 'dead').limit(20).get(),
      this.col(actor.workspaceId).limit(200).get(),
      count(runs.where('status', '==', 'success')),
      count(runs.where('status', '==', 'skipped')),
      count(runs.where('status', '==', 'failed')),
      count(runs.where('status', '==', 'retrying')),
    ])
    const oldest = overdue.docs[0]?.get('dueAt')?.toDate() as Date | undefined
    return {
      oldestOverdueJobAt: oldest?.toISOString() ?? null,
      queueLagSeconds: oldest ? Math.max(0, Math.round((now.getTime() - oldest.getTime()) / 1000)) : 0,
      retryBacklog: retrying,
      terminalFailures: dead,
      deadJobs: deadJobs.docs.map((d) => serialize({ id: d.id, kind: d.get('kind'), attempts: d.get('attempts'), lastError: d.get('lastError'), finishedAt: d.get('finishedAt') })),
      runs: { success, skipped, failed, retrying: retryingRuns },
      disabledRules: rules.docs.filter((d) => !d.get('enabled') || d.get('paused')).map((d) => ({ id: d.id, name: d.get('name'), paused: d.get('paused') })),
    }
  }
}
