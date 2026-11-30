import { useState } from 'react'
import { Button, Modal } from '@/components/ui'
import { api, ApiError, newIdempotencyKey } from '@/lib/api'
import {
  Field, FOLLOW_UP_TYPES, localInput, LOSS_REASONS, QueryState, stageLabel, toIso, toOptions, useAction, useApi,
  useLeadSettings, useMembers, words,
} from './shared'

const QUALIFICATION: [string, string][] = [
  ['need', 'Need: what problem or outcome is required?'], ['fit', 'Fit with our services'], ['authority', 'Authority: decision-maker or route to one'],
  ['budget', 'Budget or procurement path (never guess)'], ['decisionProcess', 'Decision process'], ['timing', 'Timing'], ['nextStep', 'Agreed next step'],
]

const Options = ({ values }: { values: string[] }) => <>{toOptions(values).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</>

/** Stage change or reopen, collecting the evidence the target stage requires. */
export function StageDialog({ lead, reopen, onClose }: { lead: any; reopen: boolean; onClose: () => void }) {
  const settings = useLeadSettings()
  const targets: string[] = reopen ? lead.reopenStatuses : lead.allowedStatuses
  const [status, setStatus] = useState(targets[0] ?? '')
  const [v, setV] = useState<Record<string, string>>({
    ...lead.qualification, contactType: 'call', contactOutcome: 'no_answer', followType: 'call', followDue: localInput(24), followTitle: '',
    proposalSummary: lead.proposal?.summary ?? '', objections: lead.negotiation?.objections ?? '', commitment: lead.negotiation?.commitment ?? '',
    decisionDate: '', lossReason: 'no_response', lossNote: '', noFollowUpReason: '', reason: '', contactSummary: '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (k: string, value: string) => setV((s) => ({ ...s, [k]: value }))
  const input = (k: string, label: string, error?: string, type = 'text') => (
    <Field key={k} label={label} error={error}><input className="input" type={type} value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  )

  const save = useAction(async () => {
    setErrors({})
    const body: any = { revision: lead.revision, status }
    if (v.reason) body.reason = v.reason
    if (v.contactSummary) {
      body.contactAttempt = { type: v.contactType, summary: v.contactSummary, ...(v.contactType === 'call' ? { outcome: v.contactOutcome } : {}) }
    }
    if (status === 'qualified') {
      body.qualification = Object.fromEntries(QUALIFICATION.map(([k]) => [k, v[k] ?? '']))
    }
    if (status === 'proposal') body.proposal = { summary: v.proposalSummary, ...(v.decisionDate ? { decisionDate: toIso(v.decisionDate) } : {}) }
    if (status === 'negotiation') {
      // The commitment is shown prefilled, so emptying it clears it. The date field starts empty: leaving it keeps the saved date.
      body.negotiation = { objections: v.objections, commitment: v.commitment, ...(v.decisionDate ? { decisionDate: toIso(v.decisionDate) } : {}) }
    }
    if (status === 'lost') { body.lossReason = v.lossReason; body.lossNote = v.lossNote || undefined }
    if (v.followTitle.trim() && status !== 'lost' && status !== 'won') {
      body.followUp = { type: v.followType, title: v.followTitle, dueAt: toIso(v.followDue) }
    }
    if (v.noFollowUpReason) body.noFollowUpReason = v.noFollowUpReason
    try {
      return await api.post(`/leads/${lead.id}/${reopen ? 'reopen' : 'status'}`, body)
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields)
      throw error
    }
  }, 'Stage updated', onClose)

  const needsNext = !['lost', 'won'].includes(status)
  return (
    <Modal open onClose={onClose} title={reopen ? `Reopen ${lead.name}` : `Change stage: ${lead.name}`} size="lg">
      <form className="flex flex-col gap-3 max-h-[70vh] overflow-y-auto pr-1" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="New stage">
          <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setErrors({}) }}>
            {targets.map((t) => <option key={t} value={t}>{stageLabel(settings.data, t)}</option>)}
          </select>
        </Field>
        {input('reason', reopen ? 'Why is it being reopened? (required)' : 'Reason (optional)', errors.reason)}
        {status === 'contacted' && !lead.firstResponseAt && (
          <fieldset className="grid sm:grid-cols-3 gap-2">
            <Field label="Contact type">
              <select className="input" value={v.contactType} onChange={(e) => set('contactType', e.target.value)}><Options values={['call', 'email', 'whatsapp', 'meeting']} /></select>
            </Field>
            {v.contactType === 'call' && (
              <Field label="Call outcome">
                <select className="input" value={v.contactOutcome} onChange={(e) => set('contactOutcome', e.target.value)}><Options values={['answered', 'no_answer', 'voicemail', 'wrong_number']} /></select>
              </Field>
            )}
            {input('contactSummary', 'What happened', errors.contactAttempt)}
          </fieldset>
        )}
        {status === 'qualified' && QUALIFICATION.map(([k, label]) => input(k, `${label}${k === 'decisionProcess' ? '' : ' (write "unknown" if not known)'}`, errors[`qualification.${k}`]))}
        {status === 'proposal' && input('proposalSummary', 'Offer shared', errors['proposal.summary'])}
        {status === 'negotiation' && <>{input('objections', 'Objections (write "none" if none)', errors['negotiation.objections'])}{input('commitment', 'Commitment', undefined)}</>}
        {['proposal', 'negotiation'].includes(status) && input('decisionDate', 'Decision date', errors['negotiation.decisionDate'], 'datetime-local')}
        {status === 'lost' && (
          <>
            <Field label="Loss reason" error={errors.lossReason}>
              <select className="input" value={v.lossReason} onChange={(e) => set('lossReason', e.target.value)}><Options values={LOSS_REASONS} /></select>
            </Field>
            {input('lossNote', 'Note')}
          </>
        )}
        {status === 'won' && <p className="text-sm text-theme-soft">Won records the agreement. Creating the Client is a separate, authorized step.</p>}
        {needsNext && (
          <fieldset className="grid sm:grid-cols-3 gap-2">
            <legend className="label">Next action {errors.followUp && <span className="text-danger normal-case">{errors.followUp}</span>}</legend>
            <select aria-label="Follow-up type" className="input" value={v.followType} onChange={(e) => set('followType', e.target.value)}><Options values={FOLLOW_UP_TYPES} /></select>
            <input aria-label="Follow-up title" className="input" placeholder="Title (leave empty to skip)" value={v.followTitle} onChange={(e) => set('followTitle', e.target.value)} />
            <input aria-label="Follow-up due" className="input" type="datetime-local" value={v.followDue} onChange={(e) => set('followDue', e.target.value)} />
            <input aria-label="Reason for no follow-up" className="input sm:col-span-3" placeholder="Or: why no follow-up is needed" value={v.noFollowUpReason} onChange={(e) => set('noFollowUpReason', e.target.value)} />
          </fieldset>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={status === 'lost' ? 'danger' : 'primary'} loading={save.isPending}>{status === 'lost' ? 'Mark lost' : 'Confirm'}</Button>
        </div>
      </form>
    </Modal>
  )
}

/** Conversion or conversion request. Missing Client details are asked for, never invented. */
export function ConvertDialog({ lead, request, onClose }: { lead: any; request: boolean; onClose: () => void }) {
  const info = useApi<any>(['convert', lead.id], `/leads/${lead.id}/convert/candidates`)
  const members = useMembers()
  const proposed = lead.conversionRequest?.client ?? {}
  const [existing, setExisting] = useState<string>(lead.conversionRequest?.existingClientId ?? '')
  const [client, setClient] = useState<Record<string, string>>({
    name: proposed.name ?? lead.name ?? '', company: proposed.company ?? lead.company ?? '', email: proposed.email ?? lead.email ?? '',
    phone: proposed.phone ?? lead.phone ?? '', industry: proposed.industry ?? lead.industry ?? '', address: proposed.address ?? '',
    assignedPM: proposed.assignedPM ?? '', confirmedTotalValue: String(proposed.confirmedTotalValue ?? ''),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [key] = useState(newIdempotencyKey)
  // Confirming a pending request approves it, so the server keeps proposed values that are not overridden.
  const approving = !request && lead.conversionState === 'requested'

  const save = useAction(async () => {
    setErrors({})
    const details: Record<string, unknown> = Object.fromEntries(Object.entries(client).filter(([k, value]) => value && k !== 'confirmedTotalValue'))
    if (client.confirmedTotalValue) details.confirmedTotalValue = Number(client.confirmedTotalValue)
    if (approving) {
      // An optional value the approver emptied is cleared explicitly.
      for (const k of ['address', 'assignedPM', 'confirmedTotalValue']) {
        if (!client[k] && proposed[k] != null) details[k] = null
      }
    }
    const body = approving
      ? { decision: 'approve', ...(existing ? { existingClientId: existing } : { existingClientId: null, client: details }) }
      : { ...(existing ? { existingClientId: existing } : { client: details }), ...(lead.status !== 'won' ? { markWon: true } : {}) }
    const action = request ? '/request' : approving ? '/decision' : ''
    try {
      return await api.post(`/leads/${lead.id}/convert${action}`, body, { idempotencyKey: `${key}-${JSON.stringify(body).length}` })
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields)
      throw error
    }
  }, request ? 'Conversion requested' : 'Converted to Client', onClose)

  const title = request ? `Request conversion: ${lead.company}` : lead.status === 'won' ? `Convert ${lead.company} to a Client` : `Record Won and convert ${lead.company}`
  return (
    <Modal open onClose={onClose} title={title} size="lg">
      <QueryState query={info}>
        {(data) => (
          <form className="flex flex-col gap-3 max-h-[70vh] overflow-y-auto pr-1" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <Field label="Client record">
              <select className="input" value={existing} onChange={(e) => setExisting(e.target.value)}>
                <option value="">Create a new Client</option>
                {data.items.map((c: any) => <option key={c.id} value={c.id}>Link: {c.name} · {c.company} (matched {c.matchedOn.join(', ')})</option>)}
              </select>
            </Field>
            {!existing && (
              <div className="grid sm:grid-cols-2 gap-2">
                {['name', 'company', 'email', 'phone', 'industry'].map((k) => (
                  <Field key={k} label={`${words(k)} (required)`} error={errors[`client.${k}`]}>
                    <input className="input" value={client[k]} onChange={(e) => setClient({ ...client, [k]: e.target.value })} />
                  </Field>
                ))}
                <Field label="Address"><input className="input" value={client.address} onChange={(e) => setClient({ ...client, address: e.target.value })} /></Field>
                <Field label="Delivery project manager" error={errors['client.assignedPM']}>
                  <select className="input" value={client.assignedPM} onChange={(e) => setClient({ ...client, assignedPM: e.target.value })}>
                    <option value="">None</option>
                    {members.data?.items.filter((m) => ['project_manager', 'admin'].includes(m.role)).map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
                  </select>
                </Field>
                <Field label="Confirmed total value (optional)">
                  <input className="input" type="number" min="0" value={client.confirmedTotalValue} onChange={(e) => setClient({ ...client, confirmedTotalValue: e.target.value })} />
                </Field>
                <p className="sm:col-span-2 text-xs text-theme-faint">
                  New Clients are created as {data.defaults.newClientStatus} / {data.defaults.newClientOnboardingStage}
                  {data.policyApproved ? '.' : ' (proposed defaults, not yet approved).'}
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={save.isPending}>{request ? 'Send request' : 'Confirm conversion'}</Button>
            </div>
          </form>
        )}
      </QueryState>
    </Modal>
  )
}

export function ActivityDialog({ lead, onClose }: { lead: any; onClose: () => void }) {
  const [v, setV] = useState({ type: 'call', direction: 'outbound', outcome: 'answered', summary: '', details: '' })
  const [key] = useState(newIdempotencyKey)
  const save = useAction(() => api.post(`/leads/${lead.id}/activities`, {
    type: v.type, summary: v.summary, details: v.details || undefined,
    ...(v.type !== 'note' && v.type !== 'reply' ? { direction: v.direction } : {}),
    ...(v.type === 'call' ? { outcome: v.outcome } : {}),
  }, { idempotencyKey: key }), 'Activity logged', onClose)
  return (
    <Modal open onClose={onClose} title={`Log activity: ${lead.name}`}>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Type"><select className="input" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}><Options values={['call', 'email', 'meeting', 'whatsapp', 'reply', 'note']} /></select></Field>
        {!['note', 'reply'].includes(v.type) && <Field label="Direction"><select className="input" value={v.direction} onChange={(e) => setV({ ...v, direction: e.target.value })}><Options values={['outbound', 'inbound']} /></select></Field>}
        {v.type === 'call' && <Field label="Outcome"><select className="input" value={v.outcome} onChange={(e) => setV({ ...v, outcome: e.target.value })}><Options values={['answered', 'no_answer', 'voicemail', 'wrong_number']} /></select></Field>}
        <Field label="Summary"><input className="input" required maxLength={500} value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} /></Field>
        <Field label="Details"><textarea className="input" rows={3} value={v.details} onChange={(e) => setV({ ...v, details: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Log</Button></div>
      </form>
    </Modal>
  )
}

export function FollowUpDialog({ lead, followUp, mode, onClose }: { lead: any; followUp?: any; mode: 'create' | 'complete' | 'reschedule' | 'cancel'; onClose: () => void }) {
  const [v, setV] = useState({ type: 'call', title: '', dueAt: localInput(24), text: '' })
  const save = useAction(() => mode === 'create'
    ? api.post(`/leads/${lead.id}/follow-ups`, { type: v.type, title: v.title, dueAt: toIso(v.dueAt), notes: v.text || undefined })
    : api.patch(`/follow-ups/${followUp.id}`, mode === 'complete' ? { action: 'complete', outcome: v.text }
      : mode === 'reschedule' ? { action: 'reschedule', dueAt: toIso(v.dueAt), reason: v.text || undefined } : { action: 'cancel', reason: v.text || undefined }),
  'Follow-up saved', onClose)
  return (
    <Modal open onClose={onClose} title={mode === 'create' ? `Schedule follow-up: ${lead.name}` : `${words(mode)}: ${followUp.title}`}>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        {mode === 'create' && (
          <>
            <Field label="Type"><select className="input" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}><Options values={FOLLOW_UP_TYPES} /></select></Field>
            <Field label="Title"><input className="input" required value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          </>
        )}
        {['create', 'reschedule'].includes(mode) && <Field label="Due"><input className="input" type="datetime-local" required value={v.dueAt} onChange={(e) => setV({ ...v, dueAt: e.target.value })} /></Field>}
        <Field label={mode === 'complete' ? 'Outcome' : mode === 'create' ? 'Notes' : 'Reason'}>
          <input className="input" required={mode === 'complete'} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Close</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
      </form>
    </Modal>
  )
}
