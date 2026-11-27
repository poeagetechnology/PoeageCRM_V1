import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { Confirm, dateTime, Empty, Header, Pill, QueryState, useAction, useApi, useMe, words } from './shared'

const FIELDS = ['name', 'company', 'email', 'phone', 'contactRole', 'website', 'industry', 'region', 'serviceInterest', 'estimatedValue', 'currency', 'preferredChannel', 'notes', 'priority', 'sourceDetail']

function Pair({ pair }: { pair: any }) {
  const me = useMe()
  const [survivor, setSurvivor] = useState<string>(pair.leads[0].id)
  const [useOther, setUseOther] = useState<string[]>([])
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState(false)
  const keep = pair.leads.find((l: any) => l.id === survivor)
  const other = pair.leads.find((l: any) => l.id !== survivor)
  const dismiss = useAction((why: string) => api.post(`/duplicates/${pair.id}/resolve`, { reason: why }), 'Marked as not a duplicate')
  const merge = useAction(() => api.post(`/duplicates/${pair.id}/merge`, {
    survivorId: survivor, survivorRevision: keep.revision, otherRevision: other.revision, useOtherFor: useOther, reason,
  }), 'Records merged', () => setConfirm(false))
  const differing = FIELDS.filter((f) => String(keep[f] ?? '') !== String(other[f] ?? '') && other[f])

  return (
    <article className="card p-4 flex flex-col gap-3 text-sm text-theme">
      <header className="flex flex-wrap gap-2 items-center">
        <Pill value={pair.status} /> Matched on {pair.matchedOn.map(words).join(', ')}
        {pair.similarity != null && <span>· {Math.round(pair.similarity * 100)}% similar ({pair.signals?.join('; ')})</span>}
        <span className="text-theme-faint ml-auto">{dateTime(pair.detectedAt)}</span>
      </header>
      <div className="grid sm:grid-cols-2 gap-2">
        {pair.leads.map((l: any) => (
          <label key={l.id} className="rounded-lg p-2 flex gap-2" style={{ border: '1px solid var(--border-soft)' }}>
            {pair.status === 'pending' && <input type="radio" name={`survivor-${pair.id}`} checked={survivor === l.id} onChange={() => { setSurvivor(l.id); setUseOther([]) }} />}
            <span>
              <Link className="font-medium underline" to={`/leads/${l.id}`}>{l.name} · {l.company}</Link>
              <span className="block text-xs text-theme-faint">{l.email || 'no email'} · {l.phone || 'no phone'} · {words(l.status)} · {words(l.source)}</span>
              {survivor === l.id && pair.status === 'pending' && <span className="text-xs text-success">Survives</span>}
              {l.convertedClientId && <span className="text-xs text-warning"> Converted</span>}
            </span>
          </label>
        ))}
      </div>
      {pair.status === 'pending' && (
        <>
          {me.can('lead.merge') && differing.length > 0 && (
            <fieldset><legend className="label">Take from the other record</legend>
              {differing.map((f) => (
                <label key={f} className="mr-3 inline-flex items-center gap-1">
                  <input type="checkbox" checked={useOther.includes(f)} onChange={(e) => setUseOther(e.target.checked ? [...useOther, f] : useOther.filter((x) => x !== f))} />
                  {words(f)}: {String(other[f])}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" loading={dismiss.isPending} onClick={() => { const why = window.prompt('Why are these not duplicates?'); if (why?.trim()) dismiss.mutate(why) }}>Not a duplicate</Button>
            {me.can('lead.merge') && <Button size="sm" onClick={() => setConfirm(true)}>Merge…</Button>}
          </div>
        </>
      )}
      {pair.reason && <p className="text-xs text-theme-faint">Decision: {pair.reason}</p>}
      <Confirm open={confirm} danger confirmLabel="Merge records" loading={merge.isPending} onClose={() => setConfirm(false)}
        title={`Merge ${other.company} into ${keep.company}`}
        message={`${other.name} will become a pointer to ${keep.name}. History moves across and every opt-out is kept.`}
        onConfirm={() => reason.trim() && merge.mutate()}>
        <input aria-label="Reason" className="input" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Confirm>
    </article>
  )
}

export function DuplicatesPage() {
  const [status, setStatus] = useState('pending')
  const pairs = useApi<any>(['duplicates', status], '/duplicates', { status, pageSize: 50 })
  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Duplicate review" subtitle="Candidates are never merged automatically.">
        <select aria-label="Status" className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="pending">Pending</option><option value="dismissed">Dismissed</option><option value="merged">Merged</option>
        </select>
      </Header>
      <QueryState query={pairs}>
        {(page) => !page.items.length ? <Empty title="Nothing to review" message="Matching records appear here." /> : <>{page.items.map((p: any) => <Pair key={p.id} pair={p} />)}</>}
      </QueryState>
    </div>
  )
}
