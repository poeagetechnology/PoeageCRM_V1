import { Injectable } from '@nestjs/common'
import { AuditService } from '../audit/audit.service'
import { Clock } from '../common/clock'
import { forbidden } from '../common/errors'
import { csvRow } from '../common/normalize'
import { pageQueries } from '../common/pagination'
import { LeadFilterDto } from '../leads/lead.dto'
import { Lead, STAGES } from '../leads/lead.types'
import { LeadsService } from '../leads/leads.service'
import type { Actor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import type { LeadSettings } from '../settings/settings.types'
import { MembershipService } from '../workspace/membership.service'

const VALUE_SCAN_LIMIT = 5000
export const EXPORT_LIMIT = 10_000

@Injectable()
export class DashboardService {
  constructor(
    private readonly leads: LeadsService,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Counts with the very predicate the lead list uses, so totals reconcile with it. */
  private async count(actor: Actor, filter: Partial<LeadFilterDto>, settings: LeadSettings): Promise<number> {
    const { queries } = this.leads.scopedQueries(actor, filter as LeadFilterDto, settings)
    const counts = await Promise.all(queries.map((q) => q.count().get()))
    return counts.reduce((sum, c) => sum + c.data().count, 0)
  }

  async summary(actor: Actor) {
    actor.require('lead.read')
    const settings = await this.settings.get(actor.workspaceId)
    const [sources, eligible] = await Promise.all([
      this.settings.sources(actor.workspaceId),
      this.members.eligibleOwners(actor.workspaceId),
    ])
    const scope = actor.scope('lead.read')
    const owners = eligible.filter((m) => scope === 'workspace' || (scope === 'team' ? actor.teamMemberIds.includes(m.uid) : m.uid === actor.uid)).slice(0, 50)

    const [open, unassigned, overdue, dueToday, noFollowUp, funnel, sourceMix, workload] = await Promise.all([
      this.count(actor, { status: 'open' }, settings),
      actor.can('queue.view') ? this.count(actor, { status: 'open', owner: 'unassigned' }, settings) : Promise.resolve(null),
      this.count(actor, { due: 'overdue' }, settings),
      this.count(actor, { due: 'today' }, settings),
      this.count(actor, { status: 'open', due: 'none' }, settings),
      Promise.all(STAGES.map(async (stage) => ({ stage, label: settings.stageLabels[stage], count: await this.count(actor, { status: stage }, settings) }))),
      Promise.all(sources.map(async (s) => ({ source: s.id, label: s.label, count: await this.count(actor, { status: 'open', source: s.id }, settings) }))),
      Promise.all(owners.map(async (m) => ({
        uid: m.uid, name: m.name,
        open: await this.count(actor, { status: 'open', owner: m.uid }, settings),
        overdue: await this.count(actor, { due: 'overdue', owner: m.uid }, settings),
      }))),
    ])

    const { queries } = this.leads.scopedQueries(actor, { status: 'open' } as LeadFilterDto, settings)
    const totals = new Map<string, { amount: number; leads: number }>()
    let scanned = 0
    let withoutValue = 0
    for (const query of queries) {
      const snap = await query.select('estimatedValue', 'currency', 'isTest').limit(VALUE_SCAN_LIMIT - scanned).get()
      for (const doc of snap.docs) {
        if (doc.get('isTest')) continue
        const value = doc.get('estimatedValue')
        if (typeof value !== 'number') {
          withoutValue++
          continue
        }
        const currency = doc.get('currency') || 'INR'
        const total = totals.get(currency) ?? { amount: 0, leads: 0 }
        totals.set(currency, { amount: total.amount + value, leads: total.leads + 1 })
      }
      scanned += snap.size
      if (scanned >= VALUE_SCAN_LIMIT) break
    }

    return {
      scope,
      generatedAt: this.clock.now().toISOString(),
      timezone: settings.calendar.timezone,
      open, unassigned, overdue, dueToday, openWithoutFollowUp: noFollowUp,
      funnel,
      sources: sourceMix.filter((s) => s.count > 0),
      workload: workload.filter((w) => w.open > 0 || w.overdue > 0),
      pipelineEstimate: {
        label: 'Estimated open pipeline value (not booked revenue)',
        byCurrency: [...totals].map(([currency, t]) => ({ currency, ...t })),
        leadsWithoutValue: withoutValue,
        truncated: scanned >= VALUE_SCAN_LIMIT,
      },
    }
  }

  /** Permission-checked per record, spreadsheet-safe and audited. */
  async exportCsv(actor: Actor, filter: LeadFilterDto): Promise<string> {
    actor.require('lead.export')
    if (!actor.can('lead.read')) throw forbidden()
    const settings = await this.settings.get(actor.workspaceId)
    const { queries, sort } = this.leads.scopedQueries(actor, filter, settings)
    const headers = ['id', 'name', 'company', 'email', 'phone', 'industry', 'source', 'campaignId', 'status', 'priority', 'score',
      'estimatedValue', 'currency', 'assignedTo', 'createdAt', 'nextFollowUpAt', 'convertedClientId']
    const lines = [csvRow(headers)]
    let cursor: string | undefined
    let count = 0
    let truncated = false
    do {
      const page = await pageQueries(queries, sort, cursor, 500)
      for (const doc of page.items) {
        const lead = doc.data() as Lead
        if (!actor.allows('lead.export', lead)) continue
        if (count >= EXPORT_LIMIT) {
          truncated = true
          break
        }
        const row: Record<string, unknown> = {
          ...lead, id: doc.id,
          createdAt: lead.createdAt.toDate().toISOString(),
          nextFollowUpAt: lead.nextFollowUpAt?.toDate().toISOString() ?? '',
        }
        lines.push(csvRow(headers.map((h) => row[h])))
        count++
      }
      cursor = truncated ? undefined : page.nextCursor ?? undefined
    } while (cursor)
    const { cursor: _c, pageSize: _p, ...filters } = filter
    // The search text can be a contact detail, so only its presence is recorded.
    await this.audit.recordNow(actor.workspaceId, actor.activityActor(), {
      action: 'lead.exported', details: { rows: count, truncated, filters: { ...filters, search: filters.search ? '[used]' : undefined } },
    })
    return lines.join('\r\n') + '\r\n'
  }
}
