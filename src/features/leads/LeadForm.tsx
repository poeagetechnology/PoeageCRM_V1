import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, Modal } from '@/components/ui'
import { api, ApiError, newIdempotencyKey } from '@/lib/api'
import { Field, toOptions, useAction, useLeadSettings, useMe, useMembers, useSources, words } from './shared'

const TEXT_FIELDS: [string, string, string?][] = [
  ['name', 'Contact name'], ['company', 'Company'], ['email', 'Email', 'email'], ['phone', 'Phone', 'tel'],
  ['contactRole', 'Contact role'], ['website', 'Website'], ['industry', 'Industry'], ['region', 'Region'],
  ['serviceInterest', 'Service of interest'], ['sourceDetail', 'Source detail'],
]
const SIGNALS = ['explicit_enquiry', 'demo_request', 'quote_request']

export function LeadForm({ lead, open, onClose, onSaved }: { lead?: any; open: boolean; onClose: () => void; onSaved?: (id: string) => void }) {
  if (!open) return null
  return <LeadFormBody lead={lead} onClose={onClose} onSaved={onSaved} />
}

function LeadFormBody({ lead, onClose, onSaved }: { lead?: any; onClose: () => void; onSaved?: (id: string) => void }) {
  const sources = useSources()
  const members = useMembers()
  const settings = useLeadSettings()
  const me = useMe()
  const [values, setValues] = useState<Record<string, any>>(() => ({
    ...Object.fromEntries(TEXT_FIELDS.map(([k]) => [k, lead?.[k] ?? ''])),
    source: lead?.source ?? 'manual', campaignId: lead?.campaignId ?? '', priority: lead?.priority ?? 'medium',
    estimatedValue: lead?.estimatedValue ?? '', currency: lead?.currency ?? 'INR',
    preferredChannel: lead?.preferredChannel ?? '', notes: lead?.notes ?? '', assignedTo: '__default',
    intentSignals: lead?.intentSignals ?? [],
  }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [duplicates, setDuplicates] = useState<{ candidates: any[]; hiddenCount: number } | null>(null)
  const [key] = useState(newIdempotencyKey)
  const set = (name: string, value: any) => setValues((v) => ({ ...v, [name]: value }))

  const save = useAction(async (acknowledgeDuplicates: boolean) => {
    setErrors({})
    const body: Record<string, any> = {
      ...Object.fromEntries(TEXT_FIELDS.map(([k]) => [k, values[k]])),
      priority: values.priority, notes: values.notes,
      estimatedValue: values.estimatedValue === '' ? null : Number(values.estimatedValue),
      currency: values.currency || null, preferredChannel: values.preferredChannel || null,
      intentSignals: values.intentSignals,
    }
    try {
      if (lead) return await api.patch(`/leads/${lead.id}`, { ...body, revision: lead.revision })
      if (values.assignedTo !== '__default') body.assignedTo = values.assignedTo || null
      return await api.post('/leads', { ...body, source: values.source, campaignId: values.campaignId || null, acknowledgeDuplicates },
        { idempotencyKey: `${key}-${acknowledgeDuplicates ? 'ack' : 'new'}` })
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fields)
        if (error.code === 'DUPLICATE_REVIEW_REQUIRED') setDuplicates(error.details)
      }
      throw error
    }
  }, lead ? 'Lead updated' : 'Lead created', (result: any) => {
    onClose()
    onSaved?.(result.lead?.id ?? result.id)
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(false)
  }

  return (
    <Modal open onClose={onClose} title={lead ? 'Edit lead' : 'New lead'} size="lg">
      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto pr-1">
        {TEXT_FIELDS.map(([name, label, type]) => (
          <Field key={name} label={label} error={errors[name]}>
            <input className="input" type={type ?? 'text'} required={name === 'name' || name === 'company'}
              value={values[name]} onChange={(e) => set(name, e.target.value)} />
          </Field>
        ))}
        {!lead && (
          <>
            <Field label="Source" error={errors.source}>
              <select className="input" value={values.source} onChange={(e) => set('source', e.target.value)}>
                {sources.data?.items.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </Field>
            <Field label="Campaign ID"><input className="input" value={values.campaignId} onChange={(e) => set('campaignId', e.target.value)} /></Field>
            <Field label="Owner" error={errors.assignedTo}>
              <select className="input" value={values.assignedTo} onChange={(e) => set('assignedTo', e.target.value)}>
                <option value="__default">Default for my role</option>
                <option value="">Unassigned queue</option>
                {members.data?.items.filter((m) => m.eligibleOwner && (m.uid === me.data?.uid || me.can('lead.assign')))
                  .map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
              </select>
            </Field>
          </>
        )}
        <Field label="Priority">
          <select className="input" value={values.priority} onChange={(e) => set('priority', e.target.value)}>
            {toOptions(['low', 'medium', 'high']).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Preferred channel">
          <select className="input" value={values.preferredChannel} onChange={(e) => set('preferredChannel', e.target.value)}>
            <option value="">Not known</option>
            {toOptions(['email', 'phone', 'whatsapp']).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Estimated value (an estimate)" error={errors.estimatedValue}>
          <input className="input" type="number" min="0" value={values.estimatedValue} onChange={(e) => set('estimatedValue', e.target.value)} />
        </Field>
        <Field label="Currency" error={errors.currency}>
          <input className="input" maxLength={3} value={values.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} />
        </Field>
        <fieldset className="sm:col-span-2 flex flex-wrap gap-4">
          <legend className="label">Buying signals</legend>
          {SIGNALS.map((signal) => (
            <label key={signal} className="flex items-center gap-2 text-sm text-theme">
              <input type="checkbox" checked={values.intentSignals.includes(signal)}
                onChange={(e) => set('intentSignals', e.target.checked ? [...values.intentSignals, signal] : values.intentSignals.filter((s: string) => s !== signal))} />
              {words(signal)}
            </label>
          ))}
        </fieldset>
        <div className="sm:col-span-2">
          <Field label="Notes"><textarea className="input" rows={3} value={values.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        </div>
        {settings.data && !lead && <p className="sm:col-span-2 text-xs text-theme-faint">New leads start in the New stage.</p>}

        {duplicates && (
          <div role="alert" className="sm:col-span-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-theme">
            <p className="font-medium text-warning">Possible duplicates. Nothing is merged automatically.</p>
            <ul className="mt-1 list-disc pl-5">
              {duplicates.candidates.map((c) => (
                <li key={c.id}><Link className="underline" to={`/leads/${c.id}`} onClick={onClose}>{c.name} · {c.company}</Link> (matched {c.matchedOn.join(', ')})</li>
              ))}
              {duplicates.hiddenCount > 0 && <li>{duplicates.hiddenCount} matching record(s) you cannot view</li>}
            </ul>
            <Button type="button" size="sm" className="mt-2" loading={save.isPending} onClick={() => save.mutate(true)}>Create anyway and flag for review</Button>
          </div>
        )}
        <div className="sm:col-span-2 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{lead ? 'Save changes' : 'Create lead'}</Button>
        </div>
      </form>
    </Modal>
  )
}
