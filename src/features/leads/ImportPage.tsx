import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui'
import { api, newIdempotencyKey } from '@/lib/api'
import { useToast } from '@/hooks/useToast'
import { dateTime, Field, Header, Pill, QueryState, useAction, useApi, useSources } from './shared'

export function ImportPage() {
  const toast = useToast()
  const sources = useSources()
  const history = useApi<any>(['imports'], '/imports')
  const [file, setFile] = useState<{ name: string; content: string } | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [headers, setHeaders] = useState<{ headers: string[]; fields: string[]; rowCount: number } | null>(null)
  const [preview, setPreview] = useState<any>(null)
  const [source, setSource] = useState('import')
  const [duplicateAction, setDuplicateAction] = useState('skip')

  const analyse = useAction((input: { name: string; content: string }) => api.post('/imports/preview', { fileName: input.name, content: input.content }), undefined,
    (result: any) => { setHeaders(result); setMapping(result.suggestedMapping); setPreview(null) })
  const validate = useAction(() => api.post('/imports/preview', { fileName: file!.name, content: file!.content, mapping, source }), 'Preview ready', setPreview)
  const confirm = useAction((id: string) => api.post(`/imports/${id}/confirm`, { duplicateAction }, { idempotencyKey: newIdempotencyKey() }),
    'Import queued. The worker writes the rows.', () => { setPreview(null); setHeaders(null); setFile(null) })

  const choose = async (selected: File | undefined) => {
    if (!selected) return
    if (selected.size > 2_000_000) return toast.error('File too large', 'The limit is 2 MB.')
    const next = { name: selected.name, content: await selected.text() }
    setFile(next)
    analyse.mutate(next)
  }

  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Import leads" subtitle="Upload, map, validate, review duplicates, then confirm. Up to 5,000 rows and 2 MB.">
        <Link to="/leads" className="btn-secondary">Back to leads</Link>
      </Header>
      <section className="card p-4 flex flex-col gap-3">
        <Field label="CSV file"><input type="file" accept=".csv,text/csv" className="input" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} /></Field>
        {headers && (
          <>
            <p className="text-sm text-theme">{file?.name}: {headers.rowCount} rows</p>
            <div className="grid sm:grid-cols-3 gap-2">
              {headers.headers.map((h) => (
                <Field key={h} label={h}>
                  <select className="input" value={mapping[h] ?? ''} onChange={(e) => setMapping({ ...mapping, [h]: e.target.value })}>
                    <option value="">Ignore</option>
                    {headers.fields.map((f) => <option key={f}>{f}</option>)}
                  </select>
                </Field>
              ))}
            </div>
            <Field label="Default source">
              <select className="input w-auto" value={source} onChange={(e) => setSource(e.target.value)}>
                {sources.data?.items.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </Field>
            <div><Button loading={validate.isPending} onClick={() => validate.mutate()}>Validate and preview</Button></div>
          </>
        )}
        {preview && (
          <div className="flex flex-col gap-2 text-sm text-theme">
            <p>{preview.counts.total} rows: {preview.counts.valid} valid, {preview.counts.duplicates} possible duplicates, {preview.counts.rejected} rejected.</p>
            {preview.problems.length > 0 && <ul className="max-h-48 overflow-y-auto text-xs text-theme-soft">{preview.problems.map((p: any) => <li key={p.rowNumber}>Row {p.rowNumber} ({p.check}): {p.reasons.join('; ')}</li>)}</ul>}
            <Field label="Possible duplicates">
              <select className="input w-auto" value={duplicateAction} onChange={(e) => setDuplicateAction(e.target.value)}>
                <option value="skip">Skip them</option><option value="create">Create and flag for review</option>
              </select>
            </Field>
            <div><Button loading={confirm.isPending} disabled={!preview.counts.valid && !(duplicateAction === 'create' && preview.counts.duplicates)} onClick={() => confirm.mutate(preview.id)}>Confirm import</Button></div>
          </div>
        )}
      </section>
      <QueryState query={history}>
        {(data) => (
          <section className="card p-4 text-sm text-theme">
            <div className="flex justify-between mb-2"><h2 className="font-semibold">Recent imports</h2><Button size="sm" variant="ghost" onClick={() => history.refetch()}>Refresh</Button></div>
            {!data.items.length && <p className="text-theme-faint">None yet.</p>}
            {data.items.map((i: any) => (
              <div key={i.id} className="flex flex-wrap gap-2 items-center py-1">
                <Pill value={i.state} /> {i.fileName} <span className="text-theme-faint">{dateTime(i.createdAt)}</span>
                {i.results && <span>{i.results.accepted} accepted, {i.results.skippedDuplicate} skipped, {i.results.rejected} rejected</span>}
                {i.error && <span className="text-danger">{i.error}</span>}
                {i.state === 'failed' && <Button size="sm" onClick={() => confirm.mutate(i.id)}>Resume</Button>}
                <Button size="sm" variant="secondary" onClick={() => api.download(`/imports/${i.id}/report`, 'import-report.csv').catch((e) => toast.error('Download failed', e.message))}>Report</Button>
              </div>
            ))}
          </section>
        )}
      </QueryState>
    </div>
  )
}
