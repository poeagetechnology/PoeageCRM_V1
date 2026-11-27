// Custom pipelines, sequences, calibration, scheduled research and landing pages.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import {
  dateTime, Field, FOLLOW_UP_TYPES, Header, Pill, QueryState, STAGES, Tabs, toOptions, useAction, useApi, useLeadSettings, useMe, words,
} from './shared'

type Tab = 'pipelines' | 'sequences' | 'calibration' | 'research' | 'pages'

export function AdvancedPage() {
  const settings = useLeadSettings()
  const [tab, setTab] = useState<Tab>('pipelines')
  const flag: Record<Tab, string> = { pipelines: 'customPipelines', sequences: 'sequences', calibration: 'calibration', research: 'scheduledResearch', pages: 'landingPages' }
  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Advanced lead tools" subtitle="Enable each feature in Lead settings → Advanced features." />
      <Tabs tabs={[['pipelines', 'Pipelines'], ['sequences', 'Sequences'], ['calibration', 'Score calibration'], ['research', 'Research'], ['pages', 'Landing pages']]} value={tab} onChange={setTab} />
      {settings.data && !settings.data.features[flag[tab]] && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">This feature is turned off for the workspace.</p>}
      {tab === 'pipelines' && <Pipelines />}
      {tab === 'sequences' && <Sequences />}
      {tab === 'calibration' && <Calibration />}
      {tab === 'research' && <Research />}
      {tab === 'pages' && <LandingPages />}
    </div>
  )
}

function Pipelines() {
  const query = useApi<any>(['pipelines'], '/pipelines')
  const [name, setName] = useState('')
  const [stages, setStages] = useState(STAGES.map((s) => ({ id: s as string, label: words(s), canonical: s as string })))
  const save = useAction(() => api.post('/pipelines', { name, stages }), 'Pipeline saved', () => setName(''))
  const activate = useAction((pipelineId: string | null) => api.post('/pipelines/activate', { pipelineId }), 'Active pipeline changed')
  const patch = (i: number, change: any) => setStages(stages.map((s, n) => (n === i ? { ...s, ...change } : s)))
  return (
    <>
      <QueryState query={query}>{(data) => (
        <ul className="flex flex-col gap-2">
          {data.items.map((p: any) => (
            <li key={p.id} className="card p-3 flex flex-wrap gap-2 items-center text-sm text-theme">
              <strong>{p.name}</strong> v{p.version} <span className="text-theme-faint">{p.stages.map((s: any) => s.label).join(' → ')}</span>
              {data.active?.id === p.id ? <Button size="sm" variant="secondary" className="ml-auto" onClick={() => activate.mutate(null)}>Deactivate</Button> : <Button size="sm" className="ml-auto" onClick={() => activate.mutate(p.id)}>Activate</Button>}
            </li>
          ))}
        </ul>
      )}</QueryState>
      <form className="card p-4 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="New pipeline name"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <p className="text-xs text-theme-faint">Each stage reports as one canonical stage. Every canonical stage needs at least one.</p>
        {stages.map((s, i) => (
          <div key={i} className="grid grid-cols-4 gap-2">
            <input aria-label="Stage ID" className="input" value={s.id} onChange={(e) => patch(i, { id: e.target.value })} />
            <input aria-label="Label" className="input" value={s.label} onChange={(e) => patch(i, { label: e.target.value })} />
            <select aria-label="Reports as" className="input" value={s.canonical} onChange={(e) => patch(i, { canonical: e.target.value })}>{toOptions(STAGES).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            <Button type="button" size="sm" variant="ghost" onClick={() => setStages(stages.filter((_, n) => n !== i))}>Remove</Button>
          </div>
        ))}
        <div className="flex gap-2"><Button type="button" size="sm" variant="secondary" onClick={() => setStages([...stages, { id: `stage-${stages.length + 1}`, label: '', canonical: 'qualified' }])}>Add stage</Button><Button type="submit" size="sm" loading={save.isPending}>Save pipeline</Button></div>
      </form>
    </>
  )
}

function Sequences() {
  const query = useApi<any>(['sequences'], '/sequences')
  const [name, setName] = useState('')
  const [steps, setSteps] = useState([{ delayBusinessMinutes: 0, type: 'call', title: '', subject: '', body: '' }])
  const save = useAction(() => api.post('/sequences', {
    name,
    steps: steps.map((s) => ({ delayBusinessMinutes: s.delayBusinessMinutes, type: s.type, title: s.title, ...(s.body.trim() ? { draft: { channel: 'email', subject: s.subject, body: s.body } } : {}) })),
  }), 'Sequence saved', () => setName(''))
  const patch = (i: number, change: any) => setSteps(steps.map((s, n) => (n === i ? { ...s, ...change } : s)))
  return (
    <>
      <QueryState query={query}>{(data) => <ul className="flex flex-col gap-2">{data.items.map((s: any) => <li key={s.id} className="card p-3 text-sm text-theme"><strong>{s.name}</strong> v{s.version}: {s.steps.map((x: any) => x.title).join(' → ')}</li>)}</ul>}</QueryState>
      <form className="card p-4 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="New sequence name"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <p className="text-xs text-theme-faint">Steps create follow-ups, and optionally drafts that still need approval. Enrollment stops on reply, opt-out or closure.</p>
        {steps.map((s, i) => (
          <div key={i} className="grid sm:grid-cols-3 gap-2">
            <Field label="Wait (business minutes)"><input type="number" min="0" className="input" value={s.delayBusinessMinutes} onChange={(e) => patch(i, { delayBusinessMinutes: Number(e.target.value) })} /></Field>
            <Field label="Task type"><select className="input" value={s.type} onChange={(e) => patch(i, { type: e.target.value })}>{toOptions(FOLLOW_UP_TYPES).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
            <Field label="Task title"><input className="input" required value={s.title} onChange={(e) => patch(i, { title: e.target.value })} /></Field>
            <Field label="Email draft subject (optional)"><input className="input" value={s.subject} onChange={(e) => patch(i, { subject: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Email draft body (optional)"><input className="input" value={s.body} onChange={(e) => patch(i, { body: e.target.value })} /></Field></div>
          </div>
        ))}
        <div className="flex gap-2"><Button type="button" size="sm" variant="secondary" onClick={() => setSteps([...steps, { delayBusinessMinutes: 480, type: 'call', title: '', subject: '', body: '' }])}>Add step</Button><Button type="submit" size="sm" loading={save.isPending}>Save sequence</Button></div>
      </form>
    </>
  )
}

function Calibration() {
  const query = useApi<any>(['calibration'], '/calibration')
  const analyze = useAction(() => api.post('/calibration/analyze'), 'Analysis complete')
  const decide = useAction((i: any) => api.post(`/calibration/${i.id}/decision`, { decision: i.decision }), 'Decision saved')
  const rollback = useAction((version: number) => api.post('/scoring/rollback', { version }), 'Earlier weights restored')
  const weights = (w: any) => Object.entries(w).map(([k, v]) => `${words(k)} ${v}`).join(', ')
  return (
    <>
      <div><Button loading={analyze.isPending} onClick={() => analyze.mutate()}>Compare with past outcomes</Button></div>
      <QueryState query={query}>{(data) => (
        <>
          <p className="text-sm text-theme">Current (v{data.scoring.version}): {weights(data.scoring.weights)}</p>
          {data.items.map((p: any) => (
            <div key={p.id} className="card p-3 text-sm text-theme">
              <Pill value={p.status === 'approved' ? 'success' : 'pending'} label={words(p.status)} /> {dateTime(p.createdAt)} · {p.sample.converted} converted, {p.sample.lost} lost. {p.note}
              {p.proposed && <p>Proposed: {weights(p.proposed)}</p>}
              {p.status === 'pending' && <div className="flex gap-2 mt-1"><Button size="sm" onClick={() => window.confirm('Apply these weights and rescore all leads?') && decide.mutate({ id: p.id, decision: 'approve' })}>Approve</Button><Button size="sm" variant="secondary" onClick={() => decide.mutate({ id: p.id, decision: 'reject' })}>Reject</Button></div>}
            </div>
          ))}
          <h2 className="font-semibold text-theme">Earlier versions</h2>
          {data.history.map((h: any) => <div key={h.version} className="text-sm text-theme flex gap-2 items-center">v{h.version}: {weights(h.weights)} <Button size="sm" variant="ghost" onClick={() => window.confirm(`Restore the weights of version ${h.version}?`) && rollback.mutate(h.version)}>Restore</Button></div>)}
        </>
      )}</QueryState>
    </>
  )
}

function Research() {
  const me = useMe()
  const queue = useApi<any>(['review-queue'], '/research/review-queue')
  const schedules = useApi<any>(['schedules'], '/research-schedules', undefined, me.can('settings.edit'))
  const [v, setV] = useState({ name: '', stage: '', cadenceDays: 30, maxLeadsPerRun: 5 })
  const create = useAction(() => api.post('/research-schedules', { ...v, stage: v.stage || undefined }), 'Schedule approved')
  const toggle = useAction((s: any) => api.patch(`/research-schedules/${s.id}`, { active: !s.active }), 'Schedule updated')
  return (
    <>
      <h2 className="font-semibold text-theme">Awaiting review</h2>
      <QueryState query={queue}>{(data) => !data.items.length ? <p className="text-sm text-theme-faint">Nothing waiting.</p> : <ul>{data.items.map((r: any) => <li key={r.researchId} className="text-sm text-theme"><Link className="underline" to={`/leads/${r.leadId}`}>{r.company}</Link>: {r.pendingFields} field(s), {dateTime(r.createdAt)}</li>)}</ul>}</QueryState>
      {me.can('settings.edit') && (
        <>
          <QueryState query={schedules}>{(data) => <>{data.items.map((s: any) => <div key={s.id} className="card p-3 flex flex-wrap gap-2 items-center text-sm text-theme"><strong>{s.name}</strong> every {s.cadenceDays} days, up to {s.maxLeadsPerRun} leads · last run {dateTime(s.lastRunAt)}<Button size="sm" variant="secondary" className="ml-auto" onClick={() => toggle.mutate(s)}>{s.active ? 'Pause' : 'Resume'}</Button></div>)}</>}</QueryState>
          <form className="card p-4 grid sm:grid-cols-4 gap-2 items-end" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
            <Field label="Scope name"><input className="input" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
            <Field label="Stage"><select className="input" value={v.stage} onChange={(e) => setV({ ...v, stage: e.target.value })}><option value="">All open</option>{toOptions(STAGES.slice(0, 5)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
            <Field label="Every (days)"><input type="number" min="7" max="180" className="input" value={v.cadenceDays} onChange={(e) => setV({ ...v, cadenceDays: Number(e.target.value) })} /></Field>
            <Field label="Max leads per run"><input type="number" min="1" max="20" className="input" value={v.maxLeadsPerRun} onChange={(e) => setV({ ...v, maxLeadsPerRun: Number(e.target.value) })} /></Field>
            <div><Button type="submit" size="sm" loading={create.isPending}>Approve schedule</Button></div>
          </form>
        </>
      )}
    </>
  )
}

function LandingPages() {
  const query = useApi<any>(['landing-pages'], '/landing-pages')
  const empty = { title: '', headline: '', body: '', buttonLabel: 'Send enquiry', consentText: '', campaignId: '' }
  const [v, setV] = useState<any>(empty)
  const [editing, setEditing] = useState<string | null>(null)
  const save = useAction(() => {
    const body = { ...v, consentText: v.consentText || undefined, campaignId: v.campaignId || undefined }
    return editing ? api.put(`/landing-pages/${editing}`, body) : api.post('/landing-pages', body)
  }, 'Draft saved', () => { setV(empty); setEditing(null) })
  const publish = useAction((i: any) => api.post(`/landing-pages/${i.id}/${i.action}`), 'Page updated')
  return (
    <>
      <QueryState query={query}>{(data) => <>{data.items.map((p: any) => (
        <div key={p.id} className="card p-3 flex flex-wrap gap-2 items-center text-sm text-theme">
          <strong>{p.title}</strong><Pill value={p.status === 'published' ? 'success' : 'skipped'} label={words(p.status)} />
          {p.status === 'published' && <a className="text-brand-400 underline" href={`/p/${p.publicId}`} target="_blank" rel="noopener noreferrer">Open page</a>}
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => { setEditing(p.id); setV({ title: p.title, headline: p.headline, body: p.body, buttonLabel: p.buttonLabel, consentText: p.consentText ?? '', campaignId: p.campaignId ?? '' }) }}>Edit draft</Button>
            <Button size="sm" onClick={() => publish.mutate({ id: p.id, action: 'publish' })}>Publish draft</Button>
            {p.status === 'published' && <Button size="sm" variant="danger" onClick={() => window.confirm(`Take "${p.title}" offline?`) && publish.mutate({ id: p.id, action: 'disable' })}>Disable</Button>}
          </span>
        </div>
      ))}</>}</QueryState>
      <div className="grid lg:grid-cols-2 gap-3">
        <form className="card p-4 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <h2 className="font-semibold text-theme">{editing ? 'Edit draft' : 'New page'}</h2>
          {[['title', 'Page title'], ['headline', 'Headline'], ['buttonLabel', 'Button label'], ['campaignId', 'Campaign ID'], ['consentText', 'Consent text']].map(([k, label]) => (
            <Field key={k} label={label}><input className="input" required={k === 'title' || k === 'headline'} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>
          ))}
          <Field label="Body"><textarea className="input" rows={4} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
          <Button type="submit" size="sm" loading={save.isPending}>Save draft</Button>
        </form>
        <section aria-label="Preview" className="card p-6">
          <p className="label">Preview</p>
          <h3 className="text-xl font-display font-bold text-theme">{v.headline || 'Headline'}</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm text-theme-muted">{v.body}</p>
          {v.consentText && <p className="mt-3 text-xs text-theme-soft">☐ {v.consentText}</p>}
          <span className="btn-primary mt-3 inline-flex">{v.buttonLabel}</span>
        </section>
      </div>
    </>
  )
}
