import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Modal } from '@/components/ui'
import { api } from '@/lib/api'
import {
  Confirm, dateTime, Empty, Field, FOLLOW_UP_TYPES, Header, Pill, QueryState, Tabs, toOptions, useAction, useApi, useMe, words,
} from '@/features/leads/shared'

const TRIGGERS = ['lead.created', 'lead.assigned', 'lead.status_changed', 'lead.follow_up_due', 'lead.inactive', 'lead.converted',
  'lead.duplicate_detected', 'lead.score_threshold_crossed', 'lead.sla_expired', 'lead.follow_up_overdue', 'lead.conversion_requested', 'lead.customer_replied', 'lead.opted_out']
const CONDITION_FIELDS = ['source', 'status', 'priority', 'score', 'industry', 'region', 'serviceInterest', 'assignedTo', 'campaignId', 'consentStatus']
const OPS = ['eq', 'neq', 'in', 'gte', 'lte', 'empty', 'not_empty']
const ACTIONS = ['assign_owner', 'create_follow_up', 'notify', 'set_priority', 'record_sla_breach', 'convert_or_request', 'add_note']
const DEFAULT_PARAMS: Record<string, any> = {
  create_follow_up: { followUpType: 'task', title: '', dueInBusinessMinutes: 60 },
  notify: { target: 'owner', message: '' }, set_priority: { priority: 'high' }, add_note: { message: '' },
}

const Select = ({ label, value, values, onChange }: { label: string; value: string; values: string[]; onChange: (v: string) => void }) => (
  <select aria-label={label} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
    {toOptions(values).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
)

function RuleBuilder({ rule, onClose }: { rule: any; onClose: () => void }) {
  const [draft, setDraft] = useState<any>(rule ?? { name: '', description: '', trigger: 'lead.created', conditions: [], actions: [{ type: 'notify', params: { ...DEFAULT_PARAMS.notify } }], limits: { maxRunsPerLead: null, cooldownMinutes: null } })
  const patch = (list: 'conditions' | 'actions', i: number, value: any) => setDraft({ ...draft, [list]: draft[list].map((x: any, n: number) => (n === i ? value : x)) })
  const drop = (list: 'conditions' | 'actions', i: number) => setDraft({ ...draft, [list]: draft[list].filter((_: any, n: number) => n !== i) })
  const save = useAction(() => {
    const conditions = draft.conditions.map((c: any) => ({
      field: c.field, op: c.op,
      ...(['empty', 'not_empty'].includes(c.op) ? {} : { value: c.op === 'in' ? String(c.value).split(',').map((s) => s.trim()).filter(Boolean) : c.field === 'score' ? Number(c.value) : c.value }),
    }))
    const body = { name: draft.name, description: draft.description, trigger: draft.trigger, conditions, actions: draft.actions, limits: draft.limits }
    return rule ? api.patch(`/automations/rules/${rule.id}`, { ...body, version: rule.version }) : api.post('/automations/rules', body)
  }, 'Rule saved', onClose)
  const number = (value: string) => (value === '' ? null : Number(value))

  return (
    <Modal open onClose={onClose} title={rule ? `Edit rule: ${rule.name}` : 'New rule'} size="xl">
      <form className="flex flex-col gap-3 max-h-[70vh] overflow-y-auto pr-1" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Name"><input className="input" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        <Field label="Description"><input className="input" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
        <Field label="Trigger"><Select label="Trigger" value={draft.trigger} values={TRIGGERS} onChange={(trigger) => setDraft({ ...draft, trigger })} /></Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="label">Conditions (all must match)</legend>
          {draft.conditions.map((c: any, i: number) => (
            <div key={i} className="grid grid-cols-4 gap-2">
              <Select label="Field" value={c.field} values={CONDITION_FIELDS} onChange={(field) => patch('conditions', i, { ...c, field })} />
              <Select label="Operator" value={c.op} values={OPS} onChange={(op) => patch('conditions', i, { ...c, op })} />
              <input aria-label="Value" className="input" disabled={['empty', 'not_empty'].includes(c.op)} value={Array.isArray(c.value) ? c.value.join(',') : c.value ?? ''} onChange={(e) => patch('conditions', i, { ...c, value: e.target.value })} />
              <Button type="button" size="sm" variant="ghost" onClick={() => drop('conditions', i)}>Remove</Button>
            </div>
          ))}
          <div><Button type="button" size="sm" variant="secondary" onClick={() => setDraft({ ...draft, conditions: [...draft.conditions, { field: 'source', op: 'eq', value: '' }] })}>Add condition</Button></div>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="label">Actions (no action can message a customer)</legend>
          {draft.actions.map((a: any, i: number) => {
            const p = a.params ?? {}
            const set = (change: any) => patch('actions', i, { ...a, params: { ...p, ...change } })
            return (
              <div key={i} className="rounded-lg p-2 grid sm:grid-cols-3 gap-2" style={{ border: '1px solid var(--border-soft)' }}>
                <Select label="Action" value={a.type} values={ACTIONS} onChange={(type) => patch('actions', i, { type, params: { ...(DEFAULT_PARAMS[type] ?? {}) } })} />
                {a.type === 'create_follow_up' && <>
                  <Select label="Follow-up type" value={p.followUpType} values={FOLLOW_UP_TYPES} onChange={(followUpType) => set({ followUpType })} />
                  <input aria-label="Title" className="input" placeholder="Title" value={p.title ?? ''} onChange={(e) => set({ title: e.target.value })} />
                  <Field label="Due after (business minutes)"><input className="input" type="number" min="0" value={p.dueInBusinessMinutes ?? 60} onChange={(e) => set({ dueInBusinessMinutes: Number(e.target.value) })} /></Field>
                </>}
                {a.type === 'notify' && <>
                  <Select label="Recipient" value={p.target} values={['owner', 'team_lead', 'admins', 'reviewers']} onChange={(target) => set({ target })} />
                  <input aria-label="Message" className="input" placeholder="Message" value={p.message ?? ''} onChange={(e) => set({ message: e.target.value })} />
                </>}
                {a.type === 'set_priority' && <Select label="Priority" value={p.priority} values={['low', 'medium', 'high']} onChange={(priority) => set({ priority })} />}
                {a.type === 'add_note' && <input aria-label="Note" className="input" placeholder="Note" value={p.message ?? ''} onChange={(e) => set({ message: e.target.value })} />}
                <Field label="Delay (business minutes)"><input className="input" type="number" min="0" value={a.delayBusinessMinutes ?? 0} onChange={(e) => patch('actions', i, { ...a, delayBusinessMinutes: Number(e.target.value) || undefined })} /></Field>
                <div><Button type="button" size="sm" variant="ghost" disabled={draft.actions.length === 1} onClick={() => drop('actions', i)}>Remove action</Button></div>
              </div>
            )
          })}
          <div><Button type="button" size="sm" variant="secondary" onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: 'notify', params: { ...DEFAULT_PARAMS.notify } }] })}>Add action</Button></div>
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Max runs per lead (empty = no limit)"><input className="input" type="number" min="1" value={draft.limits.maxRunsPerLead ?? ''} onChange={(e) => setDraft({ ...draft, limits: { ...draft.limits, maxRunsPerLead: number(e.target.value) } })} /></Field>
          <Field label="Cooldown minutes"><input className="input" type="number" min="1" value={draft.limits.cooldownMinutes ?? ''} onChange={(e) => setDraft({ ...draft, limits: { ...draft.limits, cooldownMinutes: number(e.target.value) } })} /></Field>
        </div>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save rule</Button></div>
      </form>
    </Modal>
  )
}

function Simulate({ rule, onClose }: { rule: any; onClose: () => void }) {
  const [search, setSearch] = useState('')
  const [leadId, setLeadId] = useState('')
  const [result, setResult] = useState<any>(null)
  const leads = useApi<any>(['simulate-leads', search], '/leads', { search, pageSize: 20 })
  const run = useAction(() => api.post('/automations/simulate', { ruleId: rule.id, leadId }), undefined, setResult)
  return (
    <Modal open onClose={onClose} title={`Test run: ${rule.name}`} size="lg">
      <div className="flex flex-col gap-3 text-sm text-theme">
        <p className="text-theme-soft">A test run changes nothing.</p>
        <input aria-label="Find lead" className="input" placeholder="Find a lead by name or company" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Lead" className="input" value={leadId} onChange={(e) => { setLeadId(e.target.value); setResult(null) }}>
          <option value="">Choose a lead</option>
          {leads.data?.items.map((l: any) => <option key={l.id} value={l.id}>{l.name} · {l.company}</option>)}
        </select>
        <div><Button disabled={!leadId} loading={run.isPending} onClick={() => run.mutate()}>Run test</Button></div>
        {result && (
          <div>
            <p className="font-medium">{result.wouldRun ? 'This rule would run.' : 'This rule would not run.'}</p>
            <ul className="list-disc pl-5">{result.conditions.map((c: any, i: number) => <li key={i}>{words(c.condition.field)} {c.condition.op} {String(c.condition.value ?? '')}: {c.matched ? 'matches' : 'does not match'}</li>)}</ul>
            {result.blockers.map((b: string) => <p key={b} className="text-warning">{b}</p>)}
            {result.actions.map((a: any, i: number) => <p key={i}>Would: {words(a.type)}</p>)}
          </div>
        )}
      </div>
    </Modal>
  )
}

export function AutomationCenterPage() {
  const me = useMe()
  const [tab, setTab] = useState<'rules' | 'runs' | 'health'>('rules')
  const [status, setStatus] = useState('')
  const [cursors, setCursors] = useState<string[]>([])
  const [editing, setEditing] = useState<any>(undefined)
  const [testing, setTesting] = useState<any>(null)
  const [toggling, setToggling] = useState<any>(null)
  const cursor = cursors[cursors.length - 1]
  const rules = useApi<any>(['rules'], '/automations/rules')
  const runs = useApi<any>(['runs', status, cursor ?? ''], '/automations/runs', { status, cursor }, tab === 'runs')
  const health = useApi<any>(['health'], '/automations/health', undefined, tab === 'health')
  const install = useAction(() => api.post('/automations/starters'), 'Starter automations installed (disabled)')
  const change = useAction((input: any) => api.patch(`/automations/rules/${input.id}`, input.body), 'Rule updated', () => setToggling(null))
  const replay = useAction((id: string) => api.post(`/automations/runs/${id}/replay`), 'Replay queued')
  const edit = me.can('automation.edit')

  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Automation center" subtitle="Rules run in the worker process. New rules start disabled.">
        {edit && <Button variant="secondary" loading={install.isPending} onClick={() => install.mutate()}>Install starters</Button>}
        {edit && <Button onClick={() => setEditing(null)}>New rule</Button>}
      </Header>
      <Tabs tabs={[['rules', 'Rules'], ['runs', 'Run history'], ['health', 'Health']]} value={tab} onChange={setTab} />

      {tab === 'rules' && (
        <QueryState query={rules}>
          {(data) => !data.items.length ? <Empty title="No rules yet" message="Install the seven starter automations, then review and enable them." /> : (
            <ul className="flex flex-col gap-2">
              {data.items.map((r: any) => (
                <li key={r.id} className="card p-3 flex flex-wrap gap-2 items-center text-sm text-theme">
                  <div className="flex-1 min-w-[240px]">
                    <div className="font-medium">{r.name} <span className="text-theme-faint">v{r.version}</span></div>
                    <div className="text-theme-soft">{r.description || r.trigger}</div>
                  </div>
                  <Pill value={!r.enabled ? 'skipped' : r.paused ? 'pending' : 'success'} label={!r.enabled ? 'Disabled' : r.paused ? 'Paused' : 'Enabled'} />
                  <Button size="sm" variant="secondary" onClick={() => setTesting(r)}>Test run</Button>
                  {edit && <>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>Edit</Button>
                    <Button size="sm" onClick={() => setToggling(r)}>{r.enabled ? 'Disable' : 'Enable'}</Button>
                    {r.enabled && <Button size="sm" variant="ghost" onClick={() => change.mutate({ id: r.id, body: { paused: !r.paused } })}>{r.paused ? 'Resume' : 'Pause'}</Button>}
                  </>}
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      )}

      {tab === 'runs' && (
        <>
          <select aria-label="Run status" className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setCursors([]) }}>
            <option value="">All outcomes</option>{toOptions(['success', 'skipped', 'failed', 'retrying', 'pending']).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <QueryState query={runs}>
            {(page) => !page.items.length ? <Empty title="No runs" message="Runs appear once enabled rules are triggered." /> : (
              <>
                <ul className="flex flex-col gap-2">
                  {page.items.map((r: any) => (
                    <li key={r.id} className="card p-3 text-sm text-theme">
                      <div className="flex flex-wrap gap-2 items-center">
                        <Pill value={r.status} /> <strong>{r.ruleName}</strong> <span className="text-theme-faint">v{r.ruleVersion} · {dateTime(r.createdAt)} · attempts {r.attempts}</span>
                        <Link className="text-brand-400 underline" to={`/leads/${r.leadId}`}>Lead</Link>
                        {r.status === 'failed' && me.can('automation.replay') && <Button size="sm" className="ml-auto" onClick={() => replay.mutate(r.id)}>Replay unfinished</Button>}
                      </div>
                      <ul className="text-xs text-theme-soft mt-1">{r.actions.map((a: any) => <li key={a.index}>{words(a.type)}: {a.status}{a.detail ? ` (${a.detail})` : ''}</li>)}</ul>
                      {r.lastError && <p className="text-xs text-danger">{r.lastError}</p>}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2 justify-end">
                  <Button size="sm" variant="secondary" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Newer</Button>
                  <Button size="sm" variant="secondary" disabled={!page.nextCursor} onClick={() => setCursors([...cursors, page.nextCursor])}>Older</Button>
                </div>
              </>
            )}
          </QueryState>
        </>
      )}

      {tab === 'health' && (
        <QueryState query={health}>
          {(h) => (
            <div className="card p-4 text-sm text-theme flex flex-col gap-1">
              <p>Oldest overdue job: {dateTime(h.oldestOverdueJobAt)} ({h.queueLagSeconds}s lag){h.queueLagSeconds > 300 && <span className="text-danger"> — check that the worker is running</span>}</p>
              <p>Retry backlog: {h.retryBacklog} · Terminal failures: {h.terminalFailures}</p>
              <p>Runs: {h.runs.success} success, {h.runs.skipped} skipped, {h.runs.failed} failed, {h.runs.retrying} retrying</p>
              <p>Disabled or paused rules: {h.disabledRules.map((r: any) => r.name).join(', ') || 'none'}</p>
              <ul className="text-xs text-danger">{h.deadJobs.map((j: any) => <li key={j.id}>{j.kind}: {j.lastError}</li>)}</ul>
            </div>
          )}
        </QueryState>
      )}

      {editing !== undefined && <RuleBuilder rule={editing} onClose={() => setEditing(undefined)} />}
      {testing && <Simulate rule={testing} onClose={() => setTesting(null)} />}
      <Confirm open={Boolean(toggling)} title={`${toggling?.enabled ? 'Disable' : 'Enable'} ${toggling?.name}`}
        message={toggling?.enabled ? 'Pending actions of this rule are suppressed.' : 'It will act on new events from now on.'}
        confirmLabel={toggling?.enabled ? 'Disable' : 'Enable'} loading={change.isPending} onClose={() => setToggling(null)}
        onConfirm={() => change.mutate({ id: toggling.id, body: { enabled: !toggling.enabled, paused: false } })} />
    </div>
  )
}
