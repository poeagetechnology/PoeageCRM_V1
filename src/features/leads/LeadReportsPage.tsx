import { useState } from 'react'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { useToast } from '@/hooks/useToast'
import { Header, QueryState, useApi, useLeadSettings, useMe, words } from './shared'

const percent = (r: any) => (r?.rate == null ? 'Unavailable' : `${Math.round(r.rate * 1000) / 10}%`)
const counts = (r: any) => `${r.numerator} of ${r.denominator}`
const minutes = (m: number | null) => (m == null ? 'Unavailable' : m < 120 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`)

function Table({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className="card p-4 overflow-x-auto">
      <h2 className="font-semibold text-theme mb-2">{title}</h2>
      {!rows.length ? <p className="text-sm text-theme-faint">No data in this window.</p> : (
        <table className="w-full"><thead><tr>{head.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="table-row">{r.map((c, j) => <td key={j} className="td">{c}</td>)}</tr>)}</tbody></table>
      )}
    </section>
  )
}

export function LeadReportsPage() {
  const day = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10)
  const [from, setFrom] = useState(day(90))
  const [to, setTo] = useState(day(-1))
  const [model, setModel] = useState('linear')
  const toast = useToast()
  const me = useMe()
  const settings = useLeadSettings()
  const range = { from: new Date(from).toISOString(), to: new Date(to).toISOString() }
  const metrics = useApi<any>(['metrics', from, to], '/reports/lead-metrics', range)
  const coaching = useApi<any>(['coaching'], '/reports/coaching', undefined, me.can('reports.coaching'))
  const attribution = useApi<any>(['attribution', model, from, to], '/reports/attribution', { model, ...range }, Boolean(settings.data?.features.multiTouchAttribution))

  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Lead reports">
        <input aria-label="From" type="date" className="input w-auto" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <input aria-label="To" type="date" className="input w-auto" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
        {me.can('lead.export') && <Button variant="secondary" onClick={() => api.download('/reports/export', 'lead-report.csv', range).catch((e) => toast.error('Export failed', e.message))}>Export</Button>}
      </Header>
      <QueryState query={metrics}>
        {(m) => (
          <>
            <p className="text-xs text-theme-faint">{m.window.note} Scope: {m.window.scope}.{m.window.truncated && ' Partial: record limit reached.'}</p>
            <Table title="Headline metrics" head={['Metric', 'Value', 'Sample']} rows={[
              ['New leads (excluding test records)', m.newLeads.count, `${m.newLeads.eligible} eligible`],
              ['Contact rate', percent(m.contactRate), counts(m.contactRate)],
              ['Qualification rate (reached Qualified or later)', percent(m.qualificationRate), counts(m.qualificationRate)],
              ['Lead-to-client conversion', percent(m.leadToClient), counts(m.leadToClient)],
              ['Median first response', minutes(m.firstResponse.medianMinutes), `${m.firstResponse.sampleSize} responded`],
              ['Median first response, business time', minutes(m.firstResponse.medianBusinessMinutes), `${m.firstResponse.sampleSize} responded`],
              ['First-response SLA compliance', percent(m.firstResponse.slaCompliance), `${counts(m.firstResponse.slaCompliance)}; ${m.firstResponse.awaiting} still within time`],
              ['Follow-ups completed on time', percent(m.followUpCompletion), counts(m.followUpCompletion)],
              ...(m.automationSuccess ? [['Automation success', percent(m.automationSuccess), `${counts(m.automationSuccess)}; ${m.automationSuccess.skipped} skipped`]] : []),
              ['AI suggestions accepted or edited', percent(m.aiQuality.acceptance), `${counts(m.aiQuality.acceptance)}; ${m.aiQuality.rejected} rejected, ${m.aiQuality.reportedInaccurate} reported inaccurate`],
            ]} />
            <Table title="Stage conversion" head={['From stage', 'Advanced', 'Sample']} rows={m.stageConversion.map((s: any) => [words(s.stage), percent(s), counts(s)])} />
            <Table title="Source quality (original attribution)" head={['Source', 'Campaign', 'Leads', 'Qualified', 'Converted', 'Cost per conversion']}
              rows={m.sourceQuality.map((s: any) => [words(s.source), s.campaignId ?? '—', s.leads, `${percent(s.qualified)} (${s.qualified.numerator})`, `${percent(s.converted)} (${s.converted.numerator})`,
                s.spend?.costPerConversion != null ? `${s.spend.currency} ${s.spend.costPerConversion} (${s.spend.sourceNote})` : 'No reliable spend data'])} />
            <Table title={m.pipelineValue.label} head={['Currency', 'Estimate', 'Leads with a value']} rows={m.pipelineValue.byCurrency.map((c: any) => [c.currency, c.amount.toLocaleString(), c.leads])} />
          </>
        )}
      </QueryState>
      {me.can('reports.coaching') && (
        <QueryState query={coaching}>
          {(c) => <Table title="Team coaching" head={['Person', 'Open', 'Overdue', 'Contacts (7 days)', 'Median first response']}
            rows={c.items.map((p: any) => [p.name, p.openLeads, p.overdue, p.contactActivitiesLast7Days, `${minutes(p.medianFirstResponseMinutes)} (n=${p.responseSample})`])} />}
        </QueryState>
      )}
      {settings.data?.features.multiTouchAttribution && (
        <>
          <select aria-label="Attribution model" className="input w-auto" value={model} onChange={(e) => setModel(e.target.value)}>
            {['first_touch', 'last_touch', 'linear', 'position_based'].map((v) => <option key={v} value={v}>{words(v)}</option>)}
          </select>
          <QueryState query={attribution}>
            {(a) => <Table title={`Attribution: ${a.creditedConversions} of ${a.conversions} conversions credited${a.reconciled ? ' (reconciled)' : ''}`}
              head={['Source', 'Campaign', 'Credited conversions']} rows={a.rows.map((r: any) => [words(r.source), r.campaignId ?? '—', r.conversions])} />}
          </QueryState>
        </>
      )}
    </div>
  )
}
