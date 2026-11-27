import { Injectable } from '@nestjs/common'
import { AuditService } from '../audit/audit.service'
import { businessMinutesBetween } from '../common/calendar'
import { Clock } from '../common/clock'
import { invalid } from '../common/errors'
import { csvRow } from '../common/normalize'
import { parseDate, ts } from '../common/serialize'
import { Store } from '../data/store'
import { FollowUp, isOpenStage, Lead, LeadRecord, LeadStage } from '../leads/lead.types'
import { FUNNEL } from '../leads/stages'
import type { Actor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import { MembershipService } from '../workspace/membership.service'

const COHORT_LIMIT = 10_000
const DAY = 86_400_000

export interface Rate {
  numerator: number
  denominator: number
  rate: number | null
  note?: string
}

export const rate = (numerator: number, denominator: number): Rate => ({
  numerator,
  denominator,
  rate: denominator ? Math.round((numerator / denominator) * 1000) / 1000 : null,
  ...(denominator ? {} : { note: 'Unavailable: no eligible records.' }),
})

export function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** "Entered Qualified or advanced past it": a documented forward skip still counts. */
export const reached = (lead: Pick<Lead, 'stagesEntered'>, stage: LeadStage) =>
  FUNNEL.slice(FUNNEL.indexOf(stage)).some((s) => Boolean(lead.stagesEntered[s]))

@Injectable()
export class ReportsService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  window(from?: string, to?: string) {
    const now = this.clock.now()
    const end = to ? parseDate(to, 'to', invalid) : now
    const start = from ? parseDate(from, 'from', invalid) : new Date(end.getTime() - 90 * DAY)
    if (start >= end) throw invalid('"from" must be earlier than "to".')
    if (end.getTime() - start.getTime() > 732 * DAY) throw invalid('Choose a window of two years or less.')
    return { start, end, now }
  }

  private async visibleLeads(actor: Actor, query: FirebaseFirestore.Query): Promise<{ leads: LeadRecord[]; truncated: boolean }> {
    const snap = await query.limit(COHORT_LIMIT + 1).get()
    const leads = snap.docs.slice(0, COHORT_LIMIT)
      .map((d) => ({ id: d.id, ...(d.data() as Lead) }))
      .filter((l) => actor.allows('reports.read', l) || (!l.assignedTo && actor.can('queue.view')))
    return { leads, truncated: snap.size > COHORT_LIMIT }
  }

  async metrics(actor: Actor, from?: string, to?: string) {
    actor.require('reports.read')
    const { start, end, now } = this.window(from, to)
    const ws = actor.workspaceId
    const settings = await this.settings.get(ws)
    const col = this.store.col(ws, 'leads')

    const created = await this.visibleLeads(actor, col.where('createdAt', '>=', ts(start)).where('createdAt', '<', ts(end)))
    // Merged-away duplicates and test records are never counted.
    const cohort = created.leads.filter((l) => !l.isTest && !l.mergedIntoId)
    const eligible = cohort.filter((l) => l.lossReason !== 'invalid_enquiry')

    const converted = eligible.filter((l) => l.convertedClientId)
    const contacted = eligible.filter((l) => l.lastContactedAt)
    const responded = cohort.filter((l) => l.firstResponseAt)
    const responseMinutes = responded.map((l) => Math.max(0, (l.firstResponseAt!.toMillis() - l.createdAt.toMillis()) / 60_000))
    const businessMinutes = responded.map((l) => businessMinutesBetween(l.createdAt.toDate(), l.firstResponseAt!.toDate(), settings.calendar))
    const slaDecided = eligible.filter((l) => l.firstResponseDueAt && (l.firstResponseAt || l.firstResponseDueAt.toDate() < now))
    const slaMet = slaDecided.filter((l) => l.firstResponseAt && l.firstResponseAt.toMillis() <= l.firstResponseDueAt!.toMillis())

    const stageConversion = FUNNEL.slice(0, -1).map((stage, i) => {
      const entered = cohort.filter((l) => l.stagesEntered[stage])
      const advanced = entered.filter((l) => FUNNEL.slice(i + 1).some((s) => l.stagesEntered[s]))
      return { stage, ...rate(advanced.length, entered.length) }
    })

    const groups = new Map<string, LeadRecord[]>()
    for (const lead of eligible) {
      // Original attribution: later touches never change it.
      const key = JSON.stringify([lead.source, lead.campaignId])
      groups.set(key, [...(groups.get(key) ?? []), lead])
    }
    const sourceQuality = [...groups].map(([key, list]) => {
      const [source, campaignId] = JSON.parse(key) as [string, string | null]
      const qualified = list.filter((l) => reached(l, 'qualified')).length
      const wins = list.filter((l) => l.convertedClientId).length
      const spend = campaignId ? settings.campaignSpend.find((s) => s.campaignId === campaignId) : undefined
      return {
        source, campaignId, leads: list.length,
        qualified: rate(qualified, list.length), converted: rate(wins, list.length),
        spend: spend ? { ...spend, costPerConversion: wins ? Math.round(spend.amount / wins) : null } : null,
      }
    }).sort((a, b) => b.leads - a.leads)

    // Pipeline value is a snapshot of what is open now, not a cohort measure.
    const openLeads = await this.visibleLeads(actor, col.where('archived', '==', false).where('isOpen', '==', true))
    const valueTotals = new Map<string, { amount: number; leads: number }>()
    for (const lead of openLeads.leads) {
      if (lead.isTest || typeof lead.estimatedValue !== 'number') continue
      const currency = lead.currency || 'INR'
      const total = valueTotals.get(currency) ?? { amount: 0, leads: 0 }
      valueTotals.set(currency, { amount: total.amount + lead.estimatedValue, leads: total.leads + 1 })
    }

    // Follow-up completion: due inside the window and already due.
    const dueEnd = end < now ? end : now
    const followUpSnap = await this.store.col<FollowUp>(ws, 'leadFollowUps')
      .where('dueAt', '>=', ts(start)).where('dueAt', '<', ts(dueEnd)).limit(COHORT_LIMIT).get()
    const allIds = [...new Set(followUpSnap.docs.map((d) => d.get('leadId') as string))]
    const visibleIds = new Set<string>()
    for (let i = 0; i < allIds.length; i += 300) {
      const snaps = await this.store.db.getAll(...allIds.slice(i, i + 300).map((id) => this.store.doc(ws, 'leads', id)))
      for (const s of snaps) {
        const lead = s.data() as Lead | undefined
        if (lead && !lead.isTest && (actor.allows('reports.read', lead) || (!lead.assignedTo && actor.can('queue.view')))) visibleIds.add(s.id)
      }
    }
    const due = followUpSnap.docs.map((d) => d.data())
      .filter((f) => visibleIds.has(f.leadId) && !(f.status === 'cancelled' && f.updatedAt.toMillis() < f.dueAt.toMillis()))
    const graceMs = settings.sla.overdueGraceMinutes * 60_000
    const onTime = due.filter((f) => f.status === 'completed' && f.completedAt!.toMillis() <= f.dueAt.toMillis() + graceMs)

    let automationSuccess: (Rate & { retrying: number; skipped: number; failed: number }) | null = null
    if (actor.can('automation.read')) {
      const runs = await this.store.col(ws, 'leadAutomationRuns')
        .where('createdAt', '>=', ts(start)).where('createdAt', '<', ts(end)).select('status').limit(COHORT_LIMIT).get()
      const by = (s: string) => runs.docs.filter((d) => d.get('status') === s).length
      automationSuccess = { ...rate(by('success'), by('success') + by('failed')), retrying: by('retrying'), skipped: by('skipped'), failed: by('failed') }
    }

    const research = await this.store.col(ws, 'leadResearch')
      .where('createdAt', '>=', ts(start)).where('createdAt', '<', ts(end)).limit(2000).get()
    const leadAccess = new Map(cohort.map((l) => [l.id, true]))
    const decisions = research.docs
      .filter((d) => actor.scope('reports.read') === 'workspace' || leadAccess.has(d.get('leadId')))
      .flatMap((d) => (d.get('fields') ?? []) as { decision: string | null; reportedInaccurate?: boolean }[])
    const decided = decisions.filter((f) => f.decision)
    const by = (decision: string) => decided.filter((f) => f.decision === decision).length

    return {
      window: {
        from: start.toISOString(), to: end.toISOString(), observedAt: now.toISOString(), scope: actor.scope('reports.read'),
        note: 'Cohort metrics cover leads created in the window, observed as of now. Follow-up and automation metrics use their own dates inside the window. Pipeline value is a current snapshot.',
        truncated: created.truncated || openLeads.truncated,
      },
      newLeads: { count: cohort.length, eligible: eligible.length, excludedTest: created.leads.filter((l) => l.isTest).length },
      contactRate: rate(contacted.length, eligible.length),
      qualificationRate: rate(cohort.filter((l) => reached(l, 'qualified')).length, cohort.length),
      stageConversion,
      leadToClient: rate(converted.length, eligible.length),
      firstResponse: {
        sampleSize: responded.length,
        medianMinutes: median(responseMinutes),
        medianBusinessMinutes: median(businessMinutes),
        slaCompliance: rate(slaMet.length, slaDecided.length),
        awaiting: eligible.length - slaDecided.length,
      },
      followUpCompletion: { ...rate(onTime.length, due.length), graceMinutes: settings.sla.overdueGraceMinutes },
      sourceQuality,
      pipelineValue: {
        label: 'Estimate of open opportunities, not booked revenue',
        byCurrency: [...valueTotals].map(([currency, t]) => ({ currency, ...t })),
        openLeads: openLeads.leads.filter((l) => !l.isTest && isOpenStage(l.status)).length,
      },
      automationSuccess,
      aiQuality: {
        acceptance: rate(by('accept') + by('edit'), decided.length),
        accepted: by('accept'), edited: by('edit'), rejected: by('reject'),
        reportedInaccurate: decisions.filter((f) => f.reportedInaccurate).length,
        awaitingReview: decisions.length - decided.length,
        note: 'Acceptance measures review decisions, not factual accuracy.',
      },
    }
  }

  async coaching(actor: Actor) {
    actor.require('reports.coaching')
    const ws = actor.workspaceId
    const now = this.clock.now()
    const members = (await this.members.eligibleOwners(ws))
      .filter((m) => actor.scope('reports.coaching') === 'workspace' || actor.teamMemberIds.includes(m.uid)).slice(0, 50)
    const rows = await Promise.all(members.map(async (m) => {
      const owned = (await this.store.col<Lead>(ws, 'leads').where('assignedTo', '==', m.uid).where('archived', '==', false).limit(1000).get())
        .docs.map((d) => d.data()).filter((l) => !l.isTest)
      const activity = await this.store.col(ws, 'leadActivities')
        .where('actor.id', '==', m.uid).where('at', '>=', ts(new Date(now.getTime() - 7 * DAY))).select('type').limit(2000).get()
      const response = owned.filter((l) => l.firstResponseAt).map((l) => (l.firstResponseAt!.toMillis() - l.createdAt.toMillis()) / 60_000)
      return {
        uid: m.uid, name: m.name,
        openLeads: owned.filter((l) => isOpenStage(l.status)).length,
        overdue: owned.filter((l) => l.nextFollowUpAt && l.nextFollowUpAt.toDate() < now).length,
        contactActivitiesLast7Days: activity.docs.filter((d) => ['call', 'email', 'whatsapp', 'meeting'].includes(d.get('type'))).length,
        medianFirstResponseMinutes: median(response),
        responseSample: response.length,
      }
    }))
    return { generatedAt: now.toISOString(), items: rows }
  }

  async exportCsv(actor: Actor, from?: string, to?: string): Promise<string> {
    actor.require('lead.export')
    const m = await this.metrics(actor, from, to)
    const rows: unknown[][] = [['metric', 'segment', 'numerator', 'denominator', 'rate', 'window_from', 'window_to']]
    const push = (metric: string, segment: string, r: Rate) =>
      rows.push([metric, segment, r.numerator, r.denominator, r.rate ?? 'unavailable', m.window.from, m.window.to])
    rows.push(['new_leads', '', m.newLeads.count, '', '', m.window.from, m.window.to])
    push('contact_rate', '', m.contactRate)
    push('qualification_rate', '', m.qualificationRate)
    for (const s of m.stageConversion) push('stage_conversion', s.stage, s)
    push('lead_to_client', '', m.leadToClient)
    push('sla_compliance', '', m.firstResponse.slaCompliance)
    push('follow_up_completion', '', m.followUpCompletion)
    for (const s of m.sourceQuality) {
      push('source_qualified', `${s.source}/${s.campaignId ?? '-'}`, s.qualified)
      push('source_converted', `${s.source}/${s.campaignId ?? '-'}`, s.converted)
    }
    for (const v of m.pipelineValue.byCurrency) rows.push(['pipeline_value_estimate', v.currency, v.amount, v.leads, '', m.window.from, m.window.to])
    await this.audit.recordNow(actor.workspaceId, actor.activityActor(), { action: 'report.exported', details: { from: m.window.from, to: m.window.to } })
    return rows.map(csvRow).join('\r\n') + '\r\n'
  }
}
