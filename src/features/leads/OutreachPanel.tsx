import { useState } from 'react'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { Confirm, Empty, Field, Pill, QueryState, useAction, useApi, useLeadSettings, words } from './shared'

/** Drafts need human approval bound to the recipient and version before they can be sent. */
export function OutreachPanel({ lead }: { lead: any }) {
  const drafts = useApi<any>(['drafts', lead.id], `/leads/${lead.id}/drafts`)
  const settings = useLeadSettings()
  const templates: any[] = settings.data?.channels?.whatsapp.approvedTemplates ?? []
  const [channel, setChannel] = useState('email')
  const [v, setV] = useState({ subject: '', body: '', templateName: '' })
  const [editing, setEditing] = useState<any>(null)
  const [sending, setSending] = useState<any>(null)
  const template = templates.find((t) => t.name === v.templateName)

  const create = useAction(() => api.post(`/leads/${lead.id}/drafts`, channel === 'email'
    ? { channel, subject: v.subject, body: v.body }
    : { channel, body: template?.body ?? '', templateName: v.templateName }), 'Draft saved', () => setV({ ...v, subject: '', body: '' }))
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
            </>
          )}
          <div className="flex gap-2">
            <Button size="sm" loading={create.isPending} disabled={channel === 'email' ? !v.body.trim() || !v.subject.trim() : !template} onClick={() => create.mutate()}>Save draft</Button>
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
                  <span><Pill value={d.status} /></span>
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
