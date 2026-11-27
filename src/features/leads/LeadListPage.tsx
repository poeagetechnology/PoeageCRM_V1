import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Download } from 'lucide-react'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { useToast } from '@/hooks/useToast'
import { LeadForm } from './LeadForm'
import {
  Confirm, dateTime, Empty, Header, memberName, Pill, QueryState, STAGES, stageLabel, useAction, useApi, useLeadSettings,
  useMe, useMembers, useSources, words,
} from './shared'

const FILTERS = ['search', 'status', 'owner', 'source', 'priority', 'due', 'archived', 'sort'] as const

export function LeadListPage() {
  const [params, setParams] = useSearchParams()
  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? '']))
  const filterKey = JSON.stringify(filters)
  const [cursors, setCursors] = useState<string[]>([])
  const [search, setSearch] = useState(filters.search)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const navigate = useNavigate()
  const toast = useToast()
  const me = useMe()
  const settings = useLeadSettings()
  const members = useMembers()
  const sources = useSources()
  const cursor = cursors[cursors.length - 1]
  const leads = useApi<any>(['list', filterKey, cursor ?? ''], '/leads', { ...filters, cursor, pageSize: 25 })
  const views = useApi<any>(['views'], '/saved-views')

  useEffect(() => { setCursors([]); setSelected([]) }, [filterKey])

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const saveView = useAction((name: string) => api.post('/saved-views', {
    name, filters: Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
  }), 'View saved')

  const assign = useAction((input: { id: string; revision: number; assigneeId: string | null }) =>
    api.post(`/leads/${input.id}/assign`, { revision: input.revision, assigneeId: input.assigneeId }), 'Owner updated')

  // Bulk: preview authorizes each record, then a confirmed run.
  const [bulk, setBulk] = useState<any>(null)
  const [bulkAction, setBulkAction] = useState('')
  const [bulkValue, setBulkValue] = useState('')
  const preview = useAction(() => api.post('/bulk/preview', {
    action: bulkAction, leadIds: selected,
    ...(bulkAction === 'assign' ? { assigneeId: bulkValue || null } : {}),
    ...(bulkAction === 'set_priority' ? { priority: bulkValue || 'medium' } : {}),
    ...(bulkAction === 'archive' ? { reason: bulkValue } : {}),
  }), undefined, setBulk)
  const execute = useAction((id: string) => api.post(`/bulk/${id}/execute`), 'Bulk change queued', () => { setBulk(null); setSelected([]) })

  const download = async () => {
    try {
      await api.download('/leads/export', 'leads.csv', filters)
    } catch (error: any) {
      toast.error('Export failed', error.message)
    }
  }

  const select = (key: string, label: string, options: [string, string][]) => (
    <select aria-label={label} className="input w-auto" value={filters[key]} onChange={(e) => set(key, e.target.value)}>
      <option value="">{label}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )

  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Leads">
        {me.can('lead.import') && <Link to="/leads/import" className="btn-secondary">Import CSV</Link>}
        {me.can('lead.export') && <Button variant="secondary" icon={<Download size={14} />} onClick={download}>Export</Button>}
        {me.can('lead.create') && <Button icon={<Plus size={15} />} onClick={() => setCreating(true)}>New lead</Button>}
      </Header>

      <form className="flex gap-2 flex-wrap items-center" onSubmit={(e) => { e.preventDefault(); set('search', search) }}>
        <input className="input w-64" aria-label="Search leads" placeholder="Name or company start, email or phone"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button type="submit" variant="secondary" size="sm">Search</Button>
        {select('status', 'Any stage', [['open', 'All open'], ...STAGES.map((s): [string, string] => [s, stageLabel(settings.data, s)])])}
        {select('owner', 'Any owner', [['me', 'Mine'], ['unassigned', 'Unassigned'], ...(members.data?.items.filter((m) => m.eligibleOwner).map((m): [string, string] => [m.uid, m.name]) ?? [])])}
        {select('source', 'Any source', sources.data?.items.map((s): [string, string] => [s.id, s.label]) ?? [])}
        {select('priority', 'Any priority', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}
        {select('due', 'Any follow-up', [['overdue', 'Overdue'], ['today', 'Due today'], ['week', 'Next 7 days'], ['none', 'Nothing scheduled']])}
        {select('sort', 'Recently updated', [['createdAt', 'Newest'], ['score', 'Highest score'], ['nextFollowUpAt', 'Next follow-up']])}
        {select('archived', 'Active', [['true', 'Archived']])}
        <select aria-label="Saved views" className="input w-auto" value="" onChange={(e) => {
          const view = views.data?.items.find((v: any) => v.id === e.target.value)
          if (view) { setParams(view.filters); setSearch(view.filters.search ?? '') }
        }}>
          <option value="">Saved views</option>
          {views.data?.items.map((v: any) => <option key={v.id} value={v.id}>{v.name}{v.shared ? ' (shared)' : ''}</option>)}
        </select>
        <Button type="button" variant="ghost" size="sm" onClick={() => { const name = window.prompt('Name this view'); if (name?.trim()) saveView.mutate(name.trim()) }}>Save view</Button>
      </form>

      {selected.length > 0 && settings.data?.features.bulkOperations && (
        <div className="card p-3 flex gap-2 flex-wrap items-center text-sm text-theme">
          <span>{selected.length} selected</span>
          <select aria-label="Bulk action" className="input w-auto" value={bulkAction} onChange={(e) => { setBulkAction(e.target.value); setBulkValue('') }}>
            <option value="">Choose action</option><option value="assign">Assign</option><option value="set_priority">Set priority</option><option value="archive">Archive</option>
          </select>
          {bulkAction === 'assign' && (
            <select aria-label="New owner" className="input w-auto" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)}>
              <option value="">Unassigned</option>
              {members.data?.items.filter((m) => m.eligibleOwner).map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
          )}
          {bulkAction === 'set_priority' && (
            <select aria-label="Priority" className="input w-auto" value={bulkValue || 'medium'} onChange={(e) => setBulkValue(e.target.value)}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
            </select>
          )}
          {bulkAction === 'archive' && <input className="input w-64" placeholder="Reason" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} />}
          <Button size="sm" disabled={!bulkAction} loading={preview.isPending} onClick={() => preview.mutate()}>Preview</Button>
        </div>
      )}

      <QueryState query={leads}>
        {(page) => !page.items.length ? (
          <Empty title="No leads match" message="Change the filters, or create your first lead." />
        ) : (
          <>
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead><tr>
                  <th className="th w-8"><span className="sr-only">Select</span></th>
                  {['Lead', 'Stage', 'Owner', 'Score', 'Priority', 'Next follow-up'].map((h) => <th key={h} className="th">{h}</th>)}
                </tr></thead>
                <tbody>
                  {page.items.map((lead: any) => (
                    <tr key={lead.id} className="table-row">
                      <td className="td"><input type="checkbox" aria-label={`Select ${lead.name}`} checked={selected.includes(lead.id)}
                        onChange={(e) => setSelected(e.target.checked ? [...selected, lead.id] : selected.filter((i) => i !== lead.id))} /></td>
                      <td className="td"><Link to={`/leads/${lead.id}`} className="font-medium text-theme underline-offset-2 hover:underline">{lead.name}</Link><div className="text-xs text-theme-faint">{lead.company}</div></td>
                      <td className="td"><Pill value={lead.status} label={stageLabel(settings.data, lead.status)} />{lead.conversionState === 'requested' && <div className="text-xs text-warning">Conversion requested</div>}</td>
                      <td className="td">
                        {lead.actions.assign ? (
                          <select aria-label={`Owner of ${lead.company}`} className="input w-40 py-1 text-xs" value={lead.assignedTo ?? ''} disabled={assign.isPending}
                            onChange={(e) => {
                              const assigneeId = e.target.value || null
                              if (window.confirm(`Change the owner of ${lead.company} to ${memberName(members.data?.items, assigneeId)}?`)) assign.mutate({ id: lead.id, revision: lead.revision, assigneeId })
                            }}>
                            <option value="">Unassigned</option>
                            {members.data?.items.filter((m) => m.eligibleOwner).map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
                          </select>
                        ) : memberName(members.data?.items, lead.assignedTo)}
                      </td>
                      <td className="td">{lead.score}</td>
                      <td className="td"><Pill value={lead.priority} /></td>
                      <td className="td">
                        <span className={lead.overdue ? 'text-danger' : ''}>{dateTime(lead.nextFollowUpAt)}</span>
                        {lead.needsNextAction && <div className="text-xs text-warning">Needs a next action</div>}
                        {lead.noFollowUpReason && <div className="text-xs text-theme-faint">{words(lead.noFollowUpReason)}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</Button>
              <Button variant="secondary" size="sm" disabled={!page.nextCursor} onClick={() => setCursors([...cursors, page.nextCursor])}>Next</Button>
            </div>
          </>
        )}
      </QueryState>

      <LeadForm open={creating} onClose={() => setCreating(false)} onSaved={(id) => navigate(`/leads/${id}`)} />
      <Confirm open={Boolean(bulk)} title="Apply bulk change" confirmLabel="Apply to permitted records" danger={bulk?.action === 'archive'}
        message={`${bulk?.items.filter((i: any) => i.allowed).length ?? 0} of ${bulk?.items.length ?? 0} records can be changed.`}
        loading={execute.isPending} onClose={() => setBulk(null)} onConfirm={() => execute.mutate(bulk.id)}>
        <ul className="max-h-48 overflow-y-auto text-xs text-theme-soft">
          {bulk?.items.map((i: any) => <li key={i.leadId}>{i.label}: {i.allowed ? 'will change' : i.reason}</li>)}
        </ul>
      </Confirm>
    </div>
  )
}
