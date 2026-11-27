import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { Header, QueryState, useAction, useApi, useMe } from './shared'

const Stat = ({ label, value, to }: { label: string; value: number | null; to: string }) => (
  <Link to={to} className="card p-4 block">
    <div className="text-2xl font-display font-bold text-theme">{value ?? '—'}</div>
    <div className="text-xs text-theme-soft mt-1">{label}</div>
  </Link>
)

function Bars({ title, rows }: { title: string; rows: { key: string; label: string; count: number; to: string; extra?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <section className="card p-4">
      <h2 className="font-semibold text-theme mb-3">{title}</h2>
      {!rows.length && <p className="text-sm text-theme-faint">No records.</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.key}>
            <Link to={row.to} className="flex items-center gap-2 text-sm text-theme">
              <span className="w-32 truncate">{row.label}</span>
              <span className="flex-1 h-2 rounded bg-brand-500/10"><span className="block h-2 rounded bg-brand-500" style={{ width: `${(row.count / max) * 100}%` }} /></span>
              <span className="w-24 text-right text-theme-soft">{row.count}{row.extra}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function LeadDashboardPage() {
  const summary = useApi<any>(['dashboard'], '/lead-dashboard/summary')
  const me = useMe()
  const [insights, setInsights] = useState<any>(null)
  const ask = useAction(() => api.post('/lead-dashboard/ai/insights'), undefined, setInsights)

  return (
    <div className="flex flex-col gap-5 animate-in">
      <Header title="Lead dashboard" subtitle={summary.data ? `Scope: ${summary.data.scope} · ${summary.data.timezone}` : undefined}>
        <Link to="/leads" className="btn-secondary">All leads</Link>
      </Header>
      <QueryState query={summary}>
        {(data) => (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Stat label="Open leads" value={data.open} to="/leads?status=open" />
              <Stat label="Unassigned" value={data.unassigned} to="/leads?status=open&owner=unassigned" />
              <Stat label="Overdue follow-ups" value={data.overdue} to="/leads?due=overdue" />
              <Stat label="Due today" value={data.dueToday} to="/leads?due=today" />
              <Stat label="Open, nothing scheduled" value={data.openWithoutFollowUp} to="/leads?status=open&due=none" />
            </div>
            <div className="grid lg:grid-cols-2 gap-3">
              <Bars title="Funnel" rows={data.funnel.map((f: any) => ({ key: f.stage, label: f.label, count: f.count, to: `/leads?status=${f.stage}` }))} />
              <Bars title="Open leads by source" rows={data.sources.map((s: any) => ({ key: s.source, label: s.label, count: s.count, to: `/leads?status=open&source=${s.source}` }))} />
              <Bars title="Owner workload" rows={data.workload.map((w: any) => ({ key: w.uid, label: w.name, count: w.open, extra: w.overdue ? ` · ${w.overdue} late` : '', to: `/leads?status=open&owner=${w.uid}` }))} />
              <section className="card p-4">
                <h2 className="font-semibold text-theme mb-1">{data.pipelineEstimate.label}</h2>
                {data.pipelineEstimate.byCurrency.map((c: any) => (
                  <p key={c.currency} className="text-xl font-display text-theme">
                    {c.currency} {c.amount.toLocaleString()} <span className="text-xs text-theme-faint">from {c.leads} lead(s)</span>
                  </p>
                ))}
                <p className="text-xs text-theme-faint mt-2">{data.pipelineEstimate.leadsWithoutValue} open lead(s) have no estimate.{data.pipelineEstimate.truncated && ' Partial: too many records.'}</p>
                {me.can('reports.read') && <Button variant="secondary" size="sm" className="mt-3" loading={ask.isPending} onClick={() => ask.mutate()}>AI pipeline insights</Button>}
                {insights && (
                  <ul className="mt-3 flex flex-col gap-2 text-sm text-theme">
                    <li className="text-xs text-warning">AI suggestions. Check them against the metrics.</li>
                    {insights.insights.map((i: any, n: number) => (
                      <li key={n}>{i.observation} <span className="text-theme-soft">{i.question}</span> <span className="text-xs text-theme-faint">[{i.metricKeys.join(', ')}]</span></li>
                    ))}
                    {!insights.insights.length && <li>No metric-backed insight was produced.</li>}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </QueryState>
    </div>
  )
}
