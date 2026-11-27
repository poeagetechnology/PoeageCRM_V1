import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import {
  Field, Header, memberName, Pill, QueryState, STAGES, Tabs, toOptions, useAction, useLeadSettings, useMembers, useSources, useApi, words,
} from './shared'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SOURCE_TYPES = ['manual', 'website', 'referral', 'event', 'import', 'partner', 'ad_campaign']
const GRANTABLE = ['lead.read', 'lead.create', 'lead.edit', 'lead.activity', 'lead.followup', 'lead.transition', 'lead.assign', 'lead.convert', 'lead.export', 'lead.import', 'lead.merge', 'reports.read', 'automation.read', 'automation.edit', 'automation.replay', 'audit.read', 'intake.manage', 'sequence.manage']
const list = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean)

/** A settings section with its own draft; saving checks the settings revision. */
function Section<T>({ title, settings, section, initial, children, note }: {
  title: string; settings: any; section: string; initial: T; note?: string
  children: (value: T, set: (v: T) => void) => ReactNode
}) {
  const [value, setValue] = useState<T>(initial)
  const save = useAction(() => api.patch('/settings', { revision: settings.revision, changes: { [section]: value } }), `${title} saved`)
  return (
    <form className="card p-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <h2 className="font-semibold text-theme">{title}</h2>
      {note && <p className="text-xs text-theme-faint">{note}</p>}
      {children(value, setValue)}
      <div><Button type="submit" size="sm" loading={save.isPending}>Save</Button></div>
    </form>
  )
}

const Num = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) =>
  <Field label={label}><input type="number" className="input" value={value} onChange={(e) => onChange(Number(e.target.value))} /></Field>
const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (b: boolean) => void }) =>
  <label className="flex items-center gap-2 text-sm text-theme"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
const Text = ({ label, value, onChange }: { label: string; value: string; onChange: (s: string) => void }) =>
  <Field label={label}><input className="input" value={value} onChange={(e) => onChange(e.target.value)} /></Field>
const Choice = ({ label, value, values, onChange }: { label: string; value: string; values: string[]; onChange: (s: string) => void }) =>
  <Field label={label}><select className="input" value={value} onChange={(e) => onChange(e.target.value)}>{toOptions(values).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>

function People({ label, ids, members, onChange }: { label: string; ids: string[]; members: any[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset><legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-3">
        {members.map((m) => <Check key={m.uid} label={`${m.name} (${words(m.role)})`} checked={ids.includes(m.uid)} onChange={(on) => onChange(on ? [...ids, m.uid] : ids.filter((i) => i !== m.uid))} />)}
      </div>
    </fieldset>
  )
}

const POLICIES: [string, string][] = [
  ['conversionAuthority', 'Who may convert: admins; project managers only by grant; sales users request.'],
  ['onboardingDefaults', 'New Client status and onboarding stage.'],
  ['teamVisibility', 'Team visibility, claimers and unassigned queue access.'],
  ['slaCalendar', 'Business hours, time zone, holidays and first-response target.'],
  ['retention', 'Retention periods. Nothing is deleted until this is signed off AND retention is on.'],
  ['supportAccess', 'Platform support access (read-only, time limited).'],
]

export function LeadSettingsPage() {
  const query = useLeadSettings()
  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Lead settings" />
      <QueryState query={query}>
        {(settings) => settings.full ? <Settings key={settings.revision} settings={settings} /> : <p className="card p-4 text-sm text-theme-soft">Only a workspace admin can change lead settings.</p>}
      </QueryState>
    </div>
  )
}

type Tab = 'policies' | 'pipeline' | 'access' | 'sources' | 'channels' | 'features'

function Settings({ settings }: { settings: any }) {
  const [tab, setTab] = useState<Tab>('policies')
  const members = useMembers().data?.items ?? []
  const approve = useAction((policy: string) => api.post('/settings/policy-approvals', { policy }), 'Policy signed off')
  const props = { settings }

  return (
    <>
      <Tabs tabs={[['policies', 'Policy sign-off'], ['pipeline', 'Stages, score & SLA'], ['access', 'Access & assignment'], ['sources', 'Sources & intake'], ['channels', 'Channels, AI & retention'], ['features', 'Advanced features']]} value={tab} onChange={setTab} />

      {tab === 'policies' && (
        <ul className="flex flex-col gap-2">
          {POLICIES.map(([key, text]) => (
            <li key={key} className="card p-3 flex flex-wrap gap-2 items-center text-sm text-theme">
              <div className="flex-1"><strong>{words(key.replace(/([A-Z])/g, ' $1'))}</strong><div className="text-theme-soft">{text}</div></div>
              {settings.policyApprovals[key]
                ? <Pill value="success" label={`Approved by ${memberName(members, settings.policyApprovals[key].approvedBy)}`} />
                : <><Pill value="pending" label="Proposed, not approved" /><Button size="sm" onClick={() => window.confirm(`Sign off: ${text}`) && approve.mutate(key)}>Sign off</Button></>}
            </li>
          ))}
        </ul>
      )}

      {tab === 'pipeline' && (
        <div className="grid lg:grid-cols-2 gap-3">
          <Section {...props} title="Stage labels" section="stageLabels" initial={settings.stageLabels} note="The eight canonical stages are fixed; only their labels change.">
            {(v: any, set) => <div className="grid grid-cols-2 gap-2">{STAGES.map((s) => <Text key={s} label={s} value={v[s]} onChange={(t) => set({ ...v, [s]: t })} />)}</div>}
          </Section>
          <Section {...props} title="Stage order" section="stageOrder" initial={settings.stageOrder as string[]}>
            {(v, set) => <ol>{v.map((s, i) => (
              <li key={s} className="flex gap-2 items-center text-sm text-theme mb-1"><span className="w-28">{words(s)}</span>
                <Button type="button" size="sm" variant="ghost" disabled={i === 0} onClick={() => { const n = [...v]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set(n) }}>Up</Button>
                <Button type="button" size="sm" variant="ghost" disabled={i === v.length - 1} onClick={() => { const n = [...v]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; set(n) }}>Down</Button>
              </li>))}</ol>}
          </Section>
          <Section {...props} title={`Score weights (version ${settings.scoring.version})`} section="scoring" initial={settings.scoring} note="Weights must total 100. Saving a change creates a new version and rescores leads.">
            {(v: any, set) => (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {Object.keys(v.weights).map((k) => <Num key={k} label={words(k)} value={v.weights[k]} onChange={(n) => set({ ...v, weights: { ...v.weights, [k]: n } })} />)}
                  <Num label="High-priority threshold" value={v.highPriorityThreshold} onChange={(n) => set({ ...v, highPriorityThreshold: n })} />
                </div>
                <p className="text-sm text-theme">Total: {Object.values<number>(v.weights).reduce((a, b) => a + b, 0)}</p>
                {['industries', 'services', 'regions'].map((k) => (
                  <Field key={k} label={`Target ${k} (comma separated)`}>
                    <input className="input" defaultValue={v.fit[k].join(', ')} onChange={(e) => set({ ...v, fit: { ...v.fit, [k]: list(e.target.value) } })} />
                  </Field>
                ))}
              </>
            )}
          </Section>
          <Section {...props} title="Business calendar" section="calendar" initial={settings.calendar}>
            {(v: any, set) => (
              <>
                <Text label="Time zone" value={v.timezone} onChange={(timezone) => set({ ...v, timezone })} />
                <div className="flex gap-3 flex-wrap">{WEEKDAYS.map((d, i) => <Check key={d} label={d} checked={v.workdays.includes(i)} onChange={(on) => set({ ...v, workdays: on ? [...v.workdays, i].sort() : v.workdays.filter((x: number) => x !== i) })} />)}</div>
                <div className="grid grid-cols-2 gap-2"><Text label="Opens (HH:mm)" value={v.start} onChange={(start) => set({ ...v, start })} /><Text label="Closes (HH:mm)" value={v.end} onChange={(end) => set({ ...v, end })} /></div>
                <Field label="Holidays (YYYY-MM-DD, comma separated)"><input className="input" defaultValue={v.holidays.join(', ')} onChange={(e) => set({ ...v, holidays: list(e.target.value) })} /></Field>
              </>
            )}
          </Section>
          <Section {...props} title="Response and inactivity targets" section="sla" initial={settings.sla}>
            {(v: any, set) => <>
              <Num label="First response (business minutes)" value={v.firstResponseBusinessMinutes} onChange={(n) => set({ ...v, firstResponseBusinessMinutes: n })} />
              <Num label="Overdue grace (minutes)" value={v.overdueGraceMinutes} onChange={(n) => set({ ...v, overdueGraceMinutes: n })} />
              <Num label="Stale after (days)" value={v.staleAfterDays} onChange={(n) => set({ ...v, staleAfterDays: n })} />
            </>}
          </Section>
          <Section {...props} title="Conversion defaults" section="conversion" initial={settings.conversion}>
            {(v: any, set) => <>
              <Choice label="New Client status" value={v.newClientStatus} values={['active', 'inactive', 'prospect']} onChange={(s) => set({ ...v, newClientStatus: s })} />
              <Choice label="Onboarding stage" value={v.newClientOnboardingStage} values={['lead', 'proposal', 'negotiation', 'onboarded', 'completed']} onChange={(s) => set({ ...v, newClientOnboardingStage: s })} />
              <Check label="Create an onboarding task on conversion" checked={v.createOnboardingTask} onChange={(b) => set({ ...v, createOnboardingTask: b })} />
              <Num label="Onboarding task due (days)" value={v.onboardingTaskDueDays} onChange={(n) => set({ ...v, onboardingTaskDueDays: n })} />
            </>}
          </Section>
        </div>
      )}

      {tab === 'access' && (
        <div className="flex flex-col gap-3">
          <Section {...props} title="Assignment" section="assignment" initial={settings.assignment} note="Round-robin and capacity routing need the advanced assignment feature.">
            {(v: any, set) => <>
              <Choice label="Routing used by the “assign owner” automation" value={v.strategy} values={['manual', 'default_owner', 'round_robin', 'capacity']} onChange={(strategy) => set({ ...v, strategy })} />
              <Field label="Default owner"><select className="input" value={v.defaultOwnerId ?? ''} onChange={(e) => set({ ...v, defaultOwnerId: e.target.value || null })}><option value="">None</option>{members.filter((m) => m.eligibleOwner).map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select></Field>
              <People label="Eligible owners (none ticked = everyone who can work leads)" ids={v.eligibleOwnerIds} members={members} onChange={(eligibleOwnerIds) => set({ ...v, eligibleOwnerIds })} />
              <Num label="Open leads per owner (capacity routing)" value={v.capacityPerOwner} onChange={(capacityPerOwner) => set({ ...v, capacityPerOwner })} />
            </>}
          </Section>
          <Section {...props} title="Teams, grants, claimers and support" section="access" initial={settings.access}>
            {(v: any, set) => (
              <>
                {v.teams.map((team: any, i: number) => {
                  const patch = (change: any) => set({ ...v, teams: v.teams.map((t: any, n: number) => (n === i ? { ...t, ...change } : t)) })
                  return (
                    <div key={team.id} className="rounded-lg p-2" style={{ border: '1px solid var(--border-soft)' }}>
                      <Text label="Team name" value={team.name} onChange={(name) => patch({ name })} />
                      <People label="Leads of this team" ids={team.leadIds} members={members} onChange={(leadIds) => patch({ leadIds })} />
                      <People label="Members" ids={team.memberIds} members={members} onChange={(memberIds) => patch({ memberIds })} />
                      <Button type="button" size="sm" variant="ghost" onClick={() => set({ ...v, teams: v.teams.filter((_: any, n: number) => n !== i) })}>Remove team</Button>
                    </div>
                  )
                })}
                <div><Button type="button" size="sm" variant="secondary" onClick={() => set({ ...v, teams: [...v.teams, { id: crypto.randomUUID(), name: 'New team', leadIds: [], memberIds: [] }] })}>Add team</Button></div>
                <Grants grants={v.grants} members={members} onChange={(grants) => set({ ...v, grants })} />
                <fieldset><legend className="label">Roles that may claim from the unassigned queue</legend><div className="flex gap-3 flex-wrap">
                  {['admin', 'project_manager', 'team_lead', 'sales_user'].map((r) => <Check key={r} label={words(r)} checked={v.claimerRoles.includes(r)} onChange={(on) => set({ ...v, claimerRoles: on ? [...v.claimerRoles, r] : v.claimerRoles.filter((x: string) => x !== r) })} />)}
                </div></fieldset>
                <People label="Additional claimers" ids={v.claimerUserIds} members={members} onChange={(claimerUserIds) => set({ ...v, claimerUserIds })} />
                <Check label="Approve read-only platform support access" checked={v.supportPolicy.approved} onChange={(approved) => set({ ...v, supportPolicy: { approved, expiresAt: approved ? v.supportPolicy.expiresAt ?? new Date(Date.now() + 7 * 86_400_000).toISOString() : null } })} />
                {v.supportPolicy.approved && <Text label="Support access expires (ISO date)" value={v.supportPolicy.expiresAt ?? ''} onChange={(expiresAt) => set({ ...v, supportPolicy: { ...v.supportPolicy, expiresAt } })} />}
              </>
            )}
          </Section>
        </div>
      )}

      {tab === 'sources' && <><Sources /><IntakeForms /></>}

      {tab === 'channels' && (
        <div className="grid lg:grid-cols-2 gap-3">
          <Section {...props} title="Outbound channels" section="channels" initial={settings.channels} note="Sending also needs a provider adapter on the server. None is configured by default.">
            {(v: any, set) => {
              const email = (c: any) => set({ ...v, email: { ...v.email, ...c } })
              const wa = (c: any) => set({ ...v, whatsapp: { ...v.whatsapp, ...c } })
              return <>
                <Check label="Enable email" checked={v.email.enabled} onChange={(enabled) => email({ enabled })} />
                <Text label="Verified sender name" value={v.email.senderName} onChange={(senderName) => email({ senderName })} />
                <Text label="Verified sender address" value={v.email.senderAddress} onChange={(senderAddress) => email({ senderAddress })} />
                <Check label="Require recorded opt-in for email" checked={v.email.requireOptIn} onChange={(requireOptIn) => email({ requireOptIn })} />
                <Check label="Enable WhatsApp (opt-in always required)" checked={v.whatsapp.enabled} onChange={(enabled) => wa({ enabled })} />
                {v.whatsapp.approvedTemplates.map((t: any, i: number) => (
                  <div key={i} className="grid grid-cols-3 gap-2">
                    <input aria-label="Template name" className="input" value={t.name} onChange={(e) => wa({ approvedTemplates: v.whatsapp.approvedTemplates.map((x: any, n: number) => (n === i ? { ...x, name: e.target.value } : x)) })} />
                    <input aria-label="Template text" className="input col-span-2" value={t.body} onChange={(e) => wa({ approvedTemplates: v.whatsapp.approvedTemplates.map((x: any, n: number) => (n === i ? { ...x, body: e.target.value } : x)) })} />
                  </div>
                ))}
                <div><Button type="button" size="sm" variant="secondary" onClick={() => wa({ approvedTemplates: [...v.whatsapp.approvedTemplates, { name: '', body: '' }] })}>Add approved template</Button></div>
              </>
            }}
          </Section>
          <Section {...props} title="AI assistance (controlled beta)" section="ai" initial={settings.ai}>
            {(v: any, set) => <>
              <Check label="Enable AI features" checked={v.enabled} onChange={(enabled) => set({ ...v, enabled })} />
              <Field label="Extra approved research domains (comma separated)"><input className="input" defaultValue={v.approvedResearchDomains.join(', ')} onChange={(e) => set({ ...v, approvedResearchDomains: list(e.target.value.toLowerCase()) })} /></Field>
              <Num label="Daily request limit" value={v.dailyRequestLimit} onChange={(dailyRequestLimit) => set({ ...v, dailyRequestLimit })} />
            </>}
          </Section>
          <Section {...props} title="Internal email notices" section="notifications" initial={settings.notifications}>
            {(v: any, set) => <><Check label="Allow assignment emails" checked={v.assignmentEmailEnabled} onChange={(b) => set({ ...v, assignmentEmailEnabled: b })} /><Check label="Allow daily digests" checked={v.emailDigestEnabled} onChange={(b) => set({ ...v, emailDigestEnabled: b })} /></>}
          </Section>
          <Section {...props} title="Retention" section="retention" initial={settings.retention} note="Suppression records, activities and the audit trail are never deleted by retention.">
            {(v: any, set) => <>
              <Check label="Delete expired records (also requires policy sign-off)" checked={v.enabled} onChange={(enabled) => set({ ...v, enabled })} />
              {['importRowDays', 'researchDays', 'deliveryDays', 'jobDays'].map((k) => <Num key={k} label={words(k.replace(/([A-Z])/g, ' $1'))} value={v[k]} onChange={(n) => set({ ...v, [k]: n })} />)}
            </>}
          </Section>
          <Section {...props} title="Campaign spend (only from reliable data)" section="campaignSpend" initial={settings.campaignSpend as any[]}>
            {(v, set) => <>
              {v.map((row, i) => (
                <div key={i} className="grid grid-cols-4 gap-2">
                  {(['campaignId', 'amount', 'currency', 'sourceNote'] as const).map((k) => <input key={k} aria-label={k} placeholder={k} className="input" type={k === 'amount' ? 'number' : 'text'} value={row[k]} onChange={(e) => set(v.map((r, n) => (n === i ? { ...r, [k]: k === 'amount' ? Number(e.target.value) : e.target.value } : r)))} />)}
                </div>
              ))}
              <div className="flex gap-2"><Button type="button" size="sm" variant="secondary" onClick={() => set([...v, { campaignId: '', amount: 0, currency: 'INR', sourceNote: '' }])}>Add</Button>{v.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => set(v.slice(0, -1))}>Remove last</Button>}</div>
            </>}
          </Section>
        </div>
      )}

      {tab === 'features' && (
        <Section {...props} title="Advanced features" section="features" initial={settings.features} note="Each increment is off until enabled.">
          {(v: any, set) => <div className="grid sm:grid-cols-2 gap-2">{Object.keys(v).map((k) => <Check key={k} label={words(k.replace(/([A-Z])/g, ' $1').toLowerCase())} checked={v[k]} onChange={(on) => set({ ...v, [k]: on })} />)}</div>}
        </Section>
      )}
    </>
  )
}

function Grants({ grants, members, onChange }: { grants: Record<string, any[]>; members: any[]; onChange: (g: Record<string, any[]>) => void }) {
  const [uid, setUid] = useState('')
  const [permission, setPermission] = useState('lead.convert')
  const [scope, setScope] = useState('team')
  const rows = Object.entries(grants).flatMap(([user, list_]) => list_.map((g) => ({ user, ...g })))
  return (
    <fieldset className="flex flex-col gap-1"><legend className="label">Explicit extra permissions</legend>
      {rows.map((r) => (
        <div key={`${r.user}-${r.permission}`} className="text-sm text-theme flex gap-2 items-center">
          {memberName(members, r.user)}: {r.permission} ({r.scope})
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ ...grants, [r.user]: grants[r.user].filter((g) => g.permission !== r.permission) })}>Remove</Button>
        </div>
      ))}
      <div className="flex gap-2 flex-wrap">
        <select aria-label="Person" className="input w-auto" value={uid} onChange={(e) => setUid(e.target.value)}><option value="">Person</option>{members.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}</select>
        <select aria-label="Permission" className="input w-auto" value={permission} onChange={(e) => setPermission(e.target.value)}>{GRANTABLE.map((p) => <option key={p}>{p}</option>)}</select>
        <select aria-label="Scope" className="input w-auto" value={scope} onChange={(e) => setScope(e.target.value)}><option value="own">Own</option><option value="team">Team</option><option value="workspace">Workspace</option></select>
        <Button type="button" size="sm" variant="secondary" disabled={!uid} onClick={() => onChange({ ...grants, [uid]: [...(grants[uid] ?? []).filter((g) => g.permission !== permission), { permission, scope }] })}>Add grant</Button>
      </div>
      <p className="text-xs text-theme-faint">Press Save to apply.</p>
    </fieldset>
  )
}

function Sources() {
  const sources = useSources()
  return <QueryState query={sources}>{(data) => <SourceEditor key={JSON.stringify(data.items)} initial={data.items} />}</QueryState>
}

function SourceEditor({ initial }: { initial: any[] }) {
  const [rows, setRows] = useState(initial)
  const save = useAction(() => api.put('/settings/sources', { sources: rows.map(({ id, label, type, active }) => ({ id, label, type, active })) }), 'Sources saved')
  const patch = (i: number, change: any) => setRows(rows.map((r, n) => (n === i ? { ...r, ...change } : r)))
  return (
    <form className="card p-4 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <h2 className="font-semibold text-theme">Lead sources</h2>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-4 gap-2 items-center">
          <input aria-label="ID" className="input" value={r.id} onChange={(e) => patch(i, { id: e.target.value })} />
          <input aria-label="Label" className="input" value={r.label} onChange={(e) => patch(i, { label: e.target.value })} />
          <select aria-label="Type" className="input" value={r.type} onChange={(e) => patch(i, { type: e.target.value })}>{SOURCE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <Check label="Active" checked={r.active} onChange={(active) => patch(i, { active })} />
        </div>
      ))}
      <div className="flex gap-2"><Button type="button" size="sm" variant="secondary" onClick={() => setRows([...rows, { id: '', label: '', type: 'referral', active: true }])}>Add source</Button><Button type="submit" size="sm" loading={save.isPending}>Save sources</Button></div>
    </form>
  )
}

function IntakeForms() {
  const forms = useApi<any>(['intake-forms'], '/intake-forms')
  const sources = useSources()
  const [v, setV] = useState({ name: '', mode: 'public', source: 'website', origins: '', consentText: '', requireConsent: false })
  const [secret, setSecret] = useState<any>(null)
  const create = useAction(() => api.post('/intake-forms', {
    name: v.name, mode: v.mode, source: v.source, allowedOrigins: list(v.origins), consentText: v.consentText || undefined, requireConsent: v.requireConsent,
  }), 'Form created', setSecret)
  const update = useAction((input: any) => api.patch(`/intake-forms/${input.id}`, input.body), 'Form updated', (r: any) => r.signingSecret && setSecret(r))
  return (
    <section className="card p-4 flex flex-col gap-3 text-sm text-theme">
      <h2 className="font-semibold">Website, partner and webhook intake</h2>
      <QueryState query={forms}>{(data) => <>{data.items.map((f: any) => (
        <div key={f.id} className="rounded-lg p-2 flex flex-col gap-1" style={{ border: '1px solid var(--border-soft)' }}>
          <div className="flex flex-wrap gap-2 items-center"><strong>{f.name}</strong><Pill value={f.enabled ? 'success' : 'skipped'} label={f.enabled ? 'Enabled' : 'Disabled'} />{f.mode} · {words(f.source)}
            <Button size="sm" variant="secondary" className="ml-auto" onClick={() => update.mutate({ id: f.id, body: { enabled: !f.enabled } })}>{f.enabled ? 'Disable' : 'Enable'}</Button>
            {f.mode === 'signed' && <Button size="sm" variant="ghost" onClick={() => window.confirm(`Rotate the secret for ${f.name}? The old one stops working.`) && update.mutate({ id: f.id, body: { rotateSecret: true } })}>Rotate secret</Button>}
          </div>
          <code className="break-all text-xs">POST {f.endpoint}</code>
        </div>
      ))}</>}</QueryState>
      {secret?.signingSecret && <p role="alert" className="rounded bg-warning/10 p-2 text-warning break-all">Signing secret for {secret.name} (shown once): <code>{secret.signingSecret}</code></p>}
      <form className="grid sm:grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
        <Text label="Form name" value={v.name} onChange={(name) => setV({ ...v, name })} />
        <Choice label="Mode" value={v.mode} values={['public', 'signed']} onChange={(mode) => setV({ ...v, mode })} />
        <Field label="Source"><select className="input" value={v.source} onChange={(e) => setV({ ...v, source: e.target.value })}>{sources.data?.items.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Field>
        <Text label="Allowed website origins (comma separated)" value={v.origins} onChange={(origins) => setV({ ...v, origins })} />
        <Text label="Consent text" value={v.consentText} onChange={(consentText) => setV({ ...v, consentText })} />
        <Check label="Consent is required" checked={v.requireConsent} onChange={(requireConsent) => setV({ ...v, requireConsent })} />
        <div><Button type="submit" size="sm" loading={create.isPending} disabled={!v.name.trim()}>Create form</Button></div>
      </form>
    </section>
  )
}
