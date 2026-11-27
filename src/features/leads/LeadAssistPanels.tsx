import { useState } from 'react'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { Confirm, dateTime, Empty, Field, Pill, QueryState, useAction, useApi, useLeadSettings, words } from './shared'

/** AI research. Nothing is treated as verified until a person accepts it. */
export function ResearchPanel({ lead }: { lead: any }) {
  const research = useApi<any>(['research', lead.id], `/leads/${lead.id}/ai/research`)
  const [context, setContext] = useState('')
  const [notes, setNotes] = useState('')
  const [explanation, setExplanation] = useState<any>(null)
  const run = useAction(() => api.post(`/leads/${lead.id}/ai/research`, { context: context || undefined }), 'Research ready for review')
  const qualify = useAction(() => api.post(`/leads/${lead.id}/ai/qualification`, { notes }), 'Suggestion ready')
  const summarise = useAction(() => api.post(`/leads/${lead.id}/ai/meeting-summary`, { transcript: notes }), 'Summary ready')
  const explain = useAction(() => api.post(`/leads/${lead.id}/ai/score-explanation`), undefined, setExplanation)
  const review = useAction((input: any) => api.post(`/leads/${lead.id}/ai/research/${input.researchId}/review`, input.body), 'Review saved')

  const decide = (researchId: string, field: any, decision: string) => {
    let value: string | undefined
    if (decision === 'edit') {
      value = window.prompt(`Corrected ${words(field.field)}`, field.value ?? '') ?? undefined
      if (!value) return
    }
    const stale = decision !== 'reject' && (lead[field.field] ?? null) !== field.baseValue
    if (stale && !window.confirm(`The lead's ${words(field.field)} changed after this suggestion (now "${lead[field.field] ?? 'empty'}"). Apply anyway?`)) return
    review.mutate({ researchId, body: { field: field.field, decision, value, confirmStale: stale || undefined } })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 flex flex-col gap-2">
        <p className="text-xs text-warning">AI output is a suggestion, not verified fact.</p>
        {lead.actions.research ? (
          <>
            <Field label="Context you want considered (optional)"><textarea className="input" rows={2} value={context} onChange={(e) => setContext(e.target.value)} /></Field>
            <div><Button size="sm" loading={run.isPending} onClick={() => run.mutate()}>Research company</Button></div>
            <Field label="Call or meeting notes"><textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={!notes.trim()} loading={qualify.isPending} onClick={() => qualify.mutate()}>Qualification help</Button>
              <Button size="sm" variant="secondary" disabled={!notes.trim()} loading={summarise.isPending} onClick={() => summarise.mutate()}>Summarise meeting</Button>
            </div>
          </>
        ) : <p className="text-sm text-theme-soft">AI assistance is turned off for this workspace, or you do not have permission to run it.</p>}
        <div><Button size="sm" variant="ghost" loading={explain.isPending} onClick={() => explain.mutate()}>Explain score</Button></div>
        {explanation && <p className="text-sm text-theme">{explanation.narrative ?? 'Rule-based breakdown only (no AI narrative). See the Overview tab.'}</p>}
      </div>

      <QueryState query={research}>
        {(data) => (
          <>
            {!data.provider.configured && <p className="text-sm text-theme-soft">No AI provider is configured on the server.</p>}
            {!data.items.length && <Empty title="No research yet" message="Run research to get sourced suggestions." />}
            {data.items.map((item: any) => (
              <article key={item.id} className="card p-4 flex flex-col gap-2 text-sm text-theme">
                <header className="flex justify-between gap-2"><strong>{words(item.kind)}</strong><span className="text-theme-faint">{dateTime(item.createdAt)} · {item.model} · <Pill value={item.status} /></span></header>
                {item.message && <p>{item.message}</p>}
                {item.summary && <p><b>Summary: </b>{item.summary.value ?? words(item.summary.status)}</p>}
                {item.sector && <p><b>Sector: </b>{item.sector.value ?? words(item.sector.status)}</p>}
                {item.likelyNeeds?.length > 0 && <div><b>Likely needs (inference): </b>{item.likelyNeeds.join('; ')}</div>}
                {item.suggestion && (
                  <dl>{Object.entries(item.suggestion).map(([k, v]: [string, any]) => <div key={k}><dt className="label">{words(k)}</dt><dd>{Array.isArray(v) ? v.join('; ') || '—' : String(v ?? '—')}</dd></div>)}</dl>
                )}
                {item.fields?.map((f: any) => (
                  <div key={f.field} className="rounded-lg p-2" style={{ border: '1px solid var(--border-soft)' }}>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span><b>{words(f.field)}:</b> {f.value ?? words(f.status)} {f.confidence && <Pill value={f.confidence} label={`${f.confidence} confidence`} />}</span>
                      <span className="text-xs text-theme-faint">retrieved {dateTime(f.retrievedAt)}</span>
                    </div>
                    {f.sourceUrls?.map((url: string) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block text-xs text-brand-400 break-all">{url}</a>)}
                    {f.sourceIds?.includes('user_context') && <span className="text-xs text-theme-faint">Source: context you supplied</span>}
                    {f.decision ? <p className="text-xs text-theme-soft">Reviewed: {f.decision}{f.finalValue ? ` → ${f.finalValue}` : ''}</p> : lead.actions.reviewResearch && (
                      <div className="flex gap-1 mt-1">
                        {f.status === 'found' && <Button size="sm" onClick={() => decide(item.id, f, 'accept')}>Accept</Button>}
                        <Button size="sm" variant="secondary" onClick={() => decide(item.id, f, 'edit')}>Edit</Button>
                        <Button size="sm" variant="secondary" onClick={() => decide(item.id, f, 'reject')}>Reject</Button>
                        {!f.reportedInaccurate && <Button size="sm" variant="ghost" onClick={() => review.mutate({ researchId: item.id, body: { field: f.field, reportInaccurate: true } })}>Report inaccurate</Button>}
                      </div>
                    )}
                  </div>
                ))}
              </article>
            ))}
          </>
        )}
      </QueryState>
    </div>
  )
}

/** Drafts need human approval bound to the recipient and version before they can be sent. */
export function OutreachPanel({ lead }: { lead: any }) {
  const drafts = useApi<any>(['drafts', lead.id], `/leads/${lead.id}/drafts`)
  const settings = useLeadSettings()
  const templates: any[] = settings.data?.channels?.whatsapp.approvedTemplates ?? []
  const [channel, setChannel] = useState('email')
  const [v, setV] = useState({ subject: '', body: '', templateName: '', service: lead.serviceInterest ?? '', tone: 'friendly and concise' })
  const [editing, setEditing] = useState<any>(null)
  const [sending, setSending] = useState<any>(null)
  const template = templates.find((t) => t.name === v.templateName)

  const create = useAction(() => api.post(`/leads/${lead.id}/drafts`, channel === 'email'
    ? { channel, subject: v.subject, body: v.body }
    : { channel, body: template?.body ?? '', templateName: v.templateName }), 'Draft saved', () => setV({ ...v, subject: '', body: '' }))
  const generate = useAction(() => api.post(`/leads/${lead.id}/ai/draft`, {
    channel, service: v.service, tone: v.tone, templateName: v.templateName || undefined,
  }), 'AI draft ready to edit')
  const update = useAction(() => api.patch(`/drafts/${editing.id}`, { version: editing.version, subject: editing.subject ?? undefined, body: editing.body }), 'Draft revised', () => setEditing(null))
  const approve = useAction((d: any) => api.post(`/drafts/${d.id}/approve`, { version: d.version, recipient: d.recipient }), 'Draft approved')
  const send = useAction((d: any) => api.post(`/drafts/${d.id}/send`, { version: d.version }), 'Message queued', () => setSending(null))
  const reconcile = useAction((input: any) => api.post(`/deliveries/${input.id}/reconcile`, { outcome: input.outcome }), 'Delivery reconciled')

  return (
    <div className="flex flex-col gap-4">
      {lead.actions.draft && (
        <div className="card p-4 flex flex-col gap-2">
          <Field label="Channel"><select className="input w-auto" value={channel} onChange={(e) => setChannel(e.target.value)}><option value="email">Email</option><option value="whatsapp">WhatsApp</option></select></Field>
          {channel === 'whatsapp' ? (
            <>
              <Field label="Approved template"><select className="input" value={v.templateName} onChange={(e) => setV({ ...v, templateName: e.target.value })}><option value="">Choose</option>{templates.map((t) => <option key={t.name}>{t.name}</option>)}</select></Field>
              {template && <p className="text-sm text-theme-soft">{template.body}</p>}
            </>
          ) : (
            <>
              <Field label="Subject"><input className="input" value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} /></Field>
              <Field label="Message"><textarea className="input" rows={4} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
              {lead.actions.research && (
                <div className="grid sm:grid-cols-2 gap-2">
                  <Field label="Service (for AI draft)"><input className="input" value={v.service} onChange={(e) => setV({ ...v, service: e.target.value })} /></Field>
                  <Field label="Tone"><input className="input" value={v.tone} onChange={(e) => setV({ ...v, tone: e.target.value })} /></Field>
                </div>
              )}
            </>
          )}
          <div className="flex gap-2">
            <Button size="sm" loading={create.isPending} disabled={channel === 'email' ? !v.body.trim() || !v.subject.trim() : !template} onClick={() => create.mutate()}>Save draft</Button>
            {lead.actions.research && <Button size="sm" variant="secondary" loading={generate.isPending} disabled={!v.service.trim()} onClick={() => generate.mutate()}>Generate with AI</Button>}
          </div>
        </div>
      )}
      <QueryState query={drafts}>
        {(data) => (
          <>
            {!data.items.length && <Empty title="No drafts" message="Drafts are never sent without approval." />}
            {data.items.map((d: any) => (
              <article key={d.id} className="card p-4 flex flex-col gap-2 text-sm text-theme">
                <header className="flex flex-wrap justify-between gap-2">
                  <strong>{words(d.channel)} · v{d.version} · {d.recipient ?? 'no recipient'}</strong>
                  <span><Pill value={d.status} />{d.generatedBy.type === 'ai' && <Pill value="ai" label="AI generated" />}</span>
                </header>
                {editing?.id === d.id ? (
                  <>
                    {d.channel === 'email' && <input aria-label="Subject" className="input" value={editing.subject ?? ''} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} />}
                    <textarea aria-label="Message" className="input" rows={5} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
                    <div className="flex gap-2"><Button size="sm" loading={update.isPending} onClick={() => update.mutate()}>Save (voids approval)</Button><Button size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
                  </>
                ) : (
                  <>
                    {d.subject && <p className="font-medium">{d.subject}</p>}
                    <p className="whitespace-pre-wrap text-theme-muted">{d.body}</p>
                  </>
                )}
                {d.blockers.length > 0 && d.status !== 'sent' && <ul className="list-disc pl-5 text-xs text-warning">{d.blockers.map((b: any) => <li key={b.message}>{b.message}</li>)}</ul>}
                {!['sent', 'queued'].includes(d.status) && (
                  <div className="flex gap-2">
                    {lead.actions.draft && <Button size="sm" variant="secondary" onClick={() => setEditing({ ...d })}>Edit</Button>}
                    {lead.actions.approveDraft && d.status === 'draft' && d.recipient && <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate(d)}>Approve for {d.recipient}</Button>}
                    {lead.actions.sendDraft && d.status === 'approved' && <Button size="sm" disabled={d.blockers.length > 0} onClick={() => setSending(d)}>Send</Button>}
                  </div>
                )}
              </article>
            ))}
            {data.deliveries.map((x: any) => (
              <div key={x.id} className="card p-3 text-sm text-theme flex flex-wrap gap-2 items-center">
                <Pill value={x.status} /> {x.channel} to {x.recipient} {x.error && <span className="text-theme-faint">{x.error}</span>}
                {x.status === 'uncertain' && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => reconcile.mutate({ id: x.id, outcome: 'confirmed_sent' })}>Provider shows sent</Button>
                    <Button size="sm" variant="secondary" onClick={() => reconcile.mutate({ id: x.id, outcome: 'confirmed_not_sent' })}>Provider shows not sent: retry</Button>
                  </>
                )}
              </div>
            ))}
          </>
        )}
      </QueryState>
      <Confirm open={Boolean(sending)} title="Send this message" confirmLabel="Send" loading={send.isPending}
        message={`Send version ${sending?.version} to ${sending?.recipient}?`} onClose={() => setSending(null)} onConfirm={() => send.mutate(sending)} />
    </div>
  )
}
