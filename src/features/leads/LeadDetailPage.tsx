import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { ActivityDialog, ConvertDialog, FollowUpDialog, StageDialog } from './LeadDialogs'
import { LeadForm } from './LeadForm'
import { OutreachPanel, ResearchPanel } from './LeadAssistPanels'
import {
  Confirm, dateTime, Empty, Header, memberName, Pill, QueryState, stageLabel, Tabs, useAction, useApi, useLeadSettings,
  useMe, useMembers, words,
} from './shared'

type Tab = 'overview' | 'activity' | 'followups' | 'research' | 'outreach' | 'client'
type Dialog =
  | { kind: 'edit' | 'stage' | 'reopen' | 'activity' | 'convert' | 'request' | 'archive' | 'reject' }
  | { kind: 'followup'; mode: 'create' | 'complete' | 'reschedule' | 'cancel'; item?: any }
  | null

export function LeadDetailPage() {
  const { id = '' } = useParams()
  const lead = useApi<any>(['lead', id], `/leads/${id}`)
  return <div className="animate-in"><QueryState query={lead}>{(data) => <LeadDetail lead={data} />}</QueryState></div>
}

function LeadDetail({ lead }: { lead: any }) {
  const settings = useLeadSettings()
  const members = useMembers()
  const me = useMe()
  const [tab, setTab] = useState<Tab>('overview')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [reason, setReason] = useState('')
  const close = () => { setDialog(null); setReason('') }
  const followUps = useApi<any>(['followups', lead.id], `/leads/${lead.id}/follow-ups`)
  const next = followUps.data?.items.find((f: any) => f.id === lead.primaryFollowUpId)

  const claim = useAction(() => api.post(`/leads/${lead.id}/claim`), 'Lead claimed')
  const assign = useAction((assigneeId: string | null) => api.post(`/leads/${lead.id}/assign`, { revision: lead.revision, assigneeId }), 'Owner updated')
  const archive = useAction(() => api.post(`/leads/${lead.id}/${lead.archived ? 'restore' : 'archive'}`,
    lead.archived ? { revision: lead.revision } : { revision: lead.revision, reason }), lead.archived ? 'Restored' : 'Archived', close)
  const reject = useAction(() => api.post(`/leads/${lead.id}/convert/decision`, { decision: 'reject', reason }), 'Request rejected', close)
  const subStage = useAction((stageId: string) => api.post(`/leads/${lead.id}/pipeline-stage`, { stageId, revision: lead.revision }), 'Stage updated')

  if (lead.mergedIntoId) {
    return <Empty title="This lead was merged" message="Its history now lives on the surviving record." action={<Link className="btn-primary" to={`/leads/${lead.mergedIntoId}`}>Open surviving lead</Link>} />
  }
  const pipelineStages = settings.data?.activePipeline?.stages.filter((s: any) => s.canonical === lead.status) ?? []
  const tabs: [Tab, string][] = [['overview', 'Overview'], ['activity', 'Activity'], ['followups', 'Follow-ups'], ['research', 'AI research'], ['outreach', 'Outreach'],
    ...(lead.convertedClientId ? [['client', 'Related Client'] as [Tab, string]] : [])]

  return (
    <div className="flex flex-col gap-4">
      <Link to="/leads" className="inline-flex items-center gap-1 text-sm text-theme-soft"><ArrowLeft size={14} /> Leads</Link>
      <Header title={lead.company} subtitle={`${lead.name}${lead.contactRole ? ` · ${lead.contactRole}` : ''}`}>
        <Pill value={lead.status} label={stageLabel(settings.data, lead.status)} />
        <Pill value={lead.priority} label={`${words(lead.priority)} priority`} />
        <Pill value="score" label={`Score ${lead.score}`} />
        {lead.archived && <Pill value="pending" label="Archived" />}
      </Header>

      <div className="flex flex-wrap gap-2 items-center">
        <span className="text-sm text-theme-soft">Owner:</span>
        {lead.actions.assign ? (
          <select aria-label="Owner" className="input w-auto" value={lead.assignedTo ?? ''} onChange={(e) => {
            const target = e.target.value || null
            if (window.confirm(`Change the owner of ${lead.company} to ${memberName(members.data?.items, target)}?`)) assign.mutate(target)
          }}>
            <option value="">Unassigned</option>
            {members.data?.items.filter((m) => m.eligibleOwner).map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
          </select>
        ) : <span className="text-sm text-theme">{memberName(members.data?.items, lead.assignedTo)}</span>}
        {lead.actions.claim && <Button size="sm" loading={claim.isPending} onClick={() => claim.mutate()}>Claim</Button>}
        {lead.actions.edit && <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'edit' })}>Edit</Button>}
        {lead.actions.activity && <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'activity' })}>Log activity / note</Button>}
        {lead.actions.followUp && lead.status !== 'lost' && <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'followup', mode: 'create' })}>Schedule follow-up</Button>}
        {lead.actions.draft && <Button size="sm" variant="secondary" onClick={() => setTab('outreach')}>Draft outreach</Button>}
        {lead.allowedStatuses.length > 0 && <Button size="sm" onClick={() => setDialog({ kind: 'stage' })}>Change stage / mark lost</Button>}
        {lead.reopenStatuses.length > 0 && <Button size="sm" onClick={() => setDialog({ kind: 'reopen' })}>Reopen</Button>}
        {lead.actions.convert && <Button size="sm" onClick={() => setDialog({ kind: 'convert' })}>{lead.status === 'won' ? 'Convert to Client' : 'Won + convert'}</Button>}
        {lead.actions.convert && lead.conversionState === 'requested' && <Button size="sm" variant="danger" onClick={() => setDialog({ kind: 'reject' })}>Reject request</Button>}
        {lead.actions.requestConversion && lead.conversionState !== 'requested' && lead.status === 'won' && <Button size="sm" onClick={() => setDialog({ kind: 'request' })}>Request conversion</Button>}
        {lead.actions.archive && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'archive' })}>{lead.archived ? 'Restore' : 'Archive'}</Button>}
        {pipelineStages.length > 0 && lead.allowedStatuses && (
          <select aria-label="Pipeline stage" className="input w-auto" value={lead.pipelineStage?.stageId ?? ''} onChange={(e) => e.target.value && subStage.mutate(e.target.value)}>
            <option value="">Pipeline sub-stage</option>
            {pipelineStages.map((s: any) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        )}
      </div>

      {lead.conversionState === 'requested' && <p role="status" className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">Conversion approval is pending.</p>}
      {lead.conversionState === 'rejected' && <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">Conversion rejected: {lead.conversionRequest?.decisionReason}</p>}

      <section className="card p-4 flex flex-wrap items-center gap-3" aria-label="Next action">
        <strong className="text-theme text-sm">Next action</strong>
        {next ? (
          <>
            <span className={`text-sm ${lead.overdue ? 'text-danger' : 'text-theme'}`}>{words(next.type)}: {next.title} · due {dateTime(next.dueAt)} · {memberName(members.data?.items, next.ownerId)}</span>
            {lead.actions.followUp && <Button size="sm" onClick={() => setDialog({ kind: 'followup', mode: 'complete', item: next })}>Complete</Button>}
          </>
        ) : <span className={`text-sm ${lead.needsNextAction ? 'text-warning' : 'text-theme-soft'}`}>{lead.noFollowUpReason ?? (lead.needsNextAction ? 'Nothing is scheduled.' : 'None')}</span>}
      </section>

      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'overview' && <Overview lead={lead} />}
      {tab === 'activity' && <Timeline leadId={lead.id} />}
      {tab === 'followups' && (
        <QueryState query={followUps}>
          {(data) => !data.items.length ? <Empty title="No follow-ups" message="Schedule the next step." /> : (
            <ul className="flex flex-col gap-2">
              {data.items.map((f: any) => (
                <li key={f.id} className="card p-3 flex flex-wrap gap-2 items-center text-sm text-theme">
                  <Pill value={f.status} /> {words(f.type)}: {f.title} <span className="text-theme-faint">due {dateTime(f.dueAt)}{f.outcome ? ` · ${f.outcome}` : ''}</span>
                  {f.status === 'pending' && lead.actions.followUp && (
                    <span className="ml-auto flex gap-1">
                      {(['complete', 'reschedule', 'cancel'] as const).map((mode) => <Button key={mode} size="sm" variant="secondary" onClick={() => setDialog({ kind: 'followup', mode, item: f })}>{words(mode)}</Button>)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      )}
      {tab === 'research' && <ResearchPanel lead={lead} />}
      {tab === 'outreach' && <OutreachPanel lead={lead} />}
      {tab === 'client' && lead.convertedClientId && (
        <div className="card p-4 text-sm text-theme">Converted {dateTime(lead.convertedAt)}. <Link className="text-brand-400 underline" to={`/clients/${lead.convertedClientId}`}>Open the Client record</Link></div>
      )}
      {me.can('lead.duplicate.review') && <DuplicateHints lead={lead} />}

      <LeadForm lead={lead} open={dialog?.kind === 'edit'} onClose={close} />
      {(dialog?.kind === 'stage' || dialog?.kind === 'reopen') && <StageDialog lead={lead} reopen={dialog.kind === 'reopen'} onClose={close} />}
      {dialog?.kind === 'activity' && <ActivityDialog lead={lead} onClose={close} />}
      {(dialog?.kind === 'convert' || dialog?.kind === 'request') && <ConvertDialog lead={lead} request={dialog.kind === 'request'} onClose={close} />}
      {dialog?.kind === 'followup' && <FollowUpDialog lead={lead} followUp={dialog.item} mode={dialog.mode} onClose={close} />}
      <Confirm open={dialog?.kind === 'archive'} title={`${lead.archived ? 'Restore' : 'Archive'} ${lead.company}`} danger={!lead.archived}
        confirmLabel={lead.archived ? 'Restore' : 'Archive'} loading={archive.isPending} onClose={close}
        message={lead.archived ? 'The lead returns to active queues.' : 'It leaves active queues and pending reminders are voided.'}
        onConfirm={() => (lead.archived || reason.trim() ? archive.mutate() : undefined)}>
        {!lead.archived && <input aria-label="Reason" className="input" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Confirm>
      <Confirm open={dialog?.kind === 'reject'} title={`Reject conversion of ${lead.company}`} confirmLabel="Reject" danger loading={reject.isPending}
        message="The requester is told why." onClose={close} onConfirm={() => reason.trim() && reject.mutate()}>
        <input aria-label="Reason" className="input" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Confirm>
    </div>
  )
}

function Overview({ lead }: { lead: any }) {
  const consent = useAction((input: any) => api.post(`/leads/${lead.id}/consent`, { revision: lead.revision, ...input }), 'Preference saved')
  const touches = useApi<any>(['touches', lead.id], `/leads/${lead.id}/touches`)
  const record = (channel: string, status: string) => {
    if (!status) return
    if (status === 'opted_out' && !window.confirm(`Record that ${lead.name} opted out of ${channel}? This cannot be reversed here.`)) return
    const source = window.prompt('How was this preference obtained?')
    if (source?.trim()) consent.mutate({ channel, status, source })
  }
  const rows: [string, any][] = [
    ['Email', lead.email], ['Phone', lead.phone], ['Website', lead.website], ['Industry', lead.industry], ['Region', lead.region],
    ['Service', lead.serviceInterest], ['Original source', `${words(lead.source)}${lead.sourceDetail ? ` (${lead.sourceDetail})` : ''}`],
    ['Campaign', lead.campaignId], ['Estimated value', lead.estimatedValue != null ? `${lead.currency ?? ''} ${lead.estimatedValue} (estimate)` : null],
    ['Last contacted', dateTime(lead.lastContactedAt)], ['First response due', dateTime(lead.firstResponseDueAt)],
    ['Loss reason', lead.lossReason ? words(lead.lossReason) : null], ['Created', dateTime(lead.createdAt)],
  ]
  return (
    <div className="grid lg:grid-cols-2 gap-3">
      <section className="card p-4">
        <h2 className="font-semibold text-theme mb-2">Profile</h2>
        <dl className="grid grid-cols-2 gap-2 text-sm">{rows.map(([k, v]) => <div key={k}><dt className="label">{k}</dt><dd className="text-theme break-words">{v || '—'}</dd></div>)}</dl>
        {lead.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-theme-muted">{lead.notes}</p>}
      </section>
      <section className="card p-4">
        <h2 className="font-semibold text-theme mb-2">Score {lead.score} · {words(lead.scoreBreakdown.band)} ({lead.scoreVersion})</h2>
        <ul className="flex flex-col gap-2">
          {lead.scoreBreakdown.components.map((c: any) => (
            <li key={c.key} className="text-sm text-theme">
              <div className="flex justify-between"><span>{c.label}</span><span>{c.points} / {c.weight}</span></div>
              {c.missing.length > 0 && <p className="text-xs text-theme-faint">Missing: {c.missing.join('; ')}</p>}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-theme-faint">A score is not a promise of conversion.</p>
      </section>
      <section className="card p-4">
        <h2 className="font-semibold text-theme mb-2">Qualification</h2>
        <dl className="text-sm">{['need', 'fit', 'authority', 'budget', 'decisionProcess', 'timing', 'nextStep'].map((k) => <div key={k} className="mb-1"><dt className="label">{words(k)}</dt><dd className="text-theme">{lead.qualification[k] || '—'}</dd></div>)}</dl>
      </section>
      <section className="card p-4">
        <h2 className="font-semibold text-theme mb-2">Communication permission</h2>
        {['email', 'phone', 'whatsapp'].map((channel) => (
          <div key={channel} className="flex flex-wrap items-center gap-2 mb-2 text-sm text-theme">
            <span className="w-24">{words(channel)}</span><Pill value={lead.consent[channel].status} />
            {lead.consent[channel].source && <span className="text-xs text-theme-faint">{lead.consent[channel].source}</span>}
            {lead.actions.edit && lead.consent[channel].status !== 'opted_out' && (
              <select aria-label={`Record ${channel} preference`} className="input w-auto ml-auto" value="" onChange={(e) => record(channel, e.target.value)}>
                <option value="">Record…</option><option value="granted">Permission granted</option><option value="opted_out">Opted out</option>
              </select>
            )}
          </div>
        ))}
        <h3 className="label mt-3">Touchpoints</h3>
        <ol className="text-xs text-theme-soft">{touches.data?.items.map((t: any) => <li key={t.id}>{dateTime(t.occurredAt)} · {words(t.source)}{t.campaignId ? ` · ${t.campaignId}` : ''}</li>)}</ol>
      </section>
    </div>
  )
}

function Timeline({ leadId }: { leadId: string }) {
  const [cursors, setCursors] = useState<string[]>([])
  const cursor = cursors[cursors.length - 1]
  const activities = useApi<any>(['activities', leadId, cursor ?? ''], `/leads/${leadId}/activities`, { cursor })
  return (
    <QueryState query={activities}>
      {(page) => (
        <>
          <ol className="flex flex-col gap-2">
            {page.items.map((a: any) => (
              <li key={a.id} className="card p-3 text-sm text-theme">
                <div className="flex flex-wrap justify-between gap-2"><span><Pill value={a.type} /> {a.summary}</span><span className="text-xs text-theme-faint">{a.actor.name} · {dateTime(a.at)}</span></div>
                {a.payload?.details && <p className="mt-1 whitespace-pre-wrap text-theme-muted">{a.payload.details}</p>}
                {a.payload?.outcome && <p className="text-xs text-theme-faint">Outcome: {words(String(a.payload.outcome))}</p>}
                {a.payload?.reason && <p className="text-xs text-theme-faint">Reason: {a.payload.reason}</p>}
              </li>
            ))}
          </ol>
          <div className="flex gap-2 justify-end mt-2">
            <Button size="sm" variant="secondary" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Newer</Button>
            <Button size="sm" variant="secondary" disabled={!page.nextCursor} onClick={() => setCursors([...cursors, page.nextCursor])}>Older</Button>
          </div>
        </>
      )}
    </QueryState>
  )
}

function DuplicateHints({ lead }: { lead: any }) {
  const settings = useLeadSettings()
  const pairs = useApi<any>(['lead-duplicates', lead.id], `/leads/${lead.id}/duplicates`)
  const fuzzy = useApi<any>(['fuzzy', lead.id], `/leads/${lead.id}/fuzzy-matches`, undefined, Boolean(settings.data?.features.fuzzyMatching))
  const recommendations = useApi<any>(['recs', lead.id], `/leads/${lead.id}/recommendations`, undefined, Boolean(settings.data?.features.recommendations))
  const flag = useAction((other: string) => api.post(`/leads/${lead.id}/fuzzy-matches/${other}/flag`), 'Sent to duplicate review')
  const enroll = useAction((sequenceId: string) => api.post(`/leads/${lead.id}/sequences/${sequenceId}/enroll`), 'Enrolled')
  const pending = pairs.data?.items.filter((p: any) => p.status === 'pending') ?? []
  return (
    <>
      {pending.length > 0 && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">{pending.length} possible duplicate(s). <Link className="underline" to="/leads/duplicates">Review</Link></p>}
      {fuzzy.data?.items.length ? (
        <section className="card p-4 text-sm text-theme">
          <h2 className="font-semibold mb-2">Similar companies</h2>
          {fuzzy.data.items.map((m: any) => (
            <div key={m.leadId} className="flex flex-wrap gap-2 items-center mb-1">
              <Link className="underline" to={`/leads/${m.leadId}`}>{m.company}</Link><span>{Math.round(m.similarity * 100)}%</span>
              <span className="text-xs text-theme-faint">{m.signals.join('; ')}</span>
              {!m.pairId && <Button size="sm" variant="secondary" onClick={() => flag.mutate(m.leadId)}>Send to review</Button>}
            </div>
          ))}
        </section>
      ) : null}
      {recommendations.data && (
        <section className="card p-4 text-sm text-theme">
          <h2 className="font-semibold mb-1">Suggested next step</h2>
          <p>{recommendations.data.nextStep}. {recommendations.data.reason}</p>
          {recommendations.data.sequences.map((s: any) => (
            <Button key={s.id} size="sm" variant="secondary" className="mr-2 mt-2" onClick={() => window.confirm(`Enroll ${lead.company} in "${s.name}" (${s.steps} steps)?`) && enroll.mutate(s.id)}>Enroll: {s.name}</Button>
          ))}
        </section>
      )}
    </>
  )
}
