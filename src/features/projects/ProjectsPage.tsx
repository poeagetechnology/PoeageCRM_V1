import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Briefcase, ExternalLink, Pencil, Trash2, Calendar } from 'lucide-react'
import { Button, Badge, SearchInput, ConfirmDialog, EmptyState, LoadingSpinner, ProgressBar, Table } from '@/components/ui'
import { LoadError } from '@/components/LoadError'
import { projectsService, clientsService, tasksService } from '@/services/firestoreService'
import { chatService } from '@/services/chatService'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useLoader } from '@/hooks/useLoader'
import { useToast } from '@/hooks/useToast'
import { access } from '@/lib/access'
import { errorMessage } from '@/lib/errors'
import { formatDate, formatCurrency } from '@/lib/utils'
import type { Project, Client } from '@/types'
import type { Person } from '@/features/tasks/TaskModal'
import { ProjectForm, PROJECT_STATUS_OPTIONS, type ProjectFormData } from './ProjectForm'

export function ProjectsPage() {
  const canEdit = access.writeCrm(useAuthStore((s) => s.user?.role))
  const [projects, setProjects] = useState<Project[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null)
  const [saving, setSaving] = useState(false)
  const { success, error: showError } = useToast()

  const { loading, error: loadError, reload } = useLoader(async () => {
    const [p, c, members] = await Promise.all([projectsService.getAll(), clientsService.getAll(), chatService.getWorkspaceMembers()])
    setProjects(p)
    setClients(c)
    setPeople(members)
  })

  const openCreate = () => { setEditing(null); setModalOpen(true) }
  const openEdit = (p: Project) => { setEditing(p); setModalOpen(true) }

  const save = async (data: ProjectFormData) => {
    setSaving(true)
    try {
      if (editing) await projectsService.update(editing.id, data)
      else await projectsService.create({ ...data, teamMemberIds: [], tags: [] })
      setModalOpen(false)
      success('Project saved')
      await reload()
    } catch (e) {
      showError('Could not save the project', errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setSaving(true)
    try {
      // Tasks go first, so a failure leaves the project in place to retry.
      const tasks = await tasksService.getAll([tasksService.where('projectId', '==', deleteTarget.id)])
      await Promise.all(tasks.map(t => tasksService.delete(t.id)))
      await projectsService.delete(deleteTarget.id)
      setDeleteTarget(null)
      success('Project deleted')
      await reload()
    } catch (e) {
      showError('Could not delete the project', errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const clientName = (p: Project) => clients.find(c => c.id === p.clientId)?.name ?? p.clientName
  const term = search.toLowerCase()
  const filtered = projects.filter(p =>
    ((p.title || '').toLowerCase().includes(term) || (clientName(p) || '').toLowerCase().includes(term)) &&
    (!filterStatus || p.status === filterStatus))

  return (
    <div className="flex flex-col gap-6 animate-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Projects</h1>
          <p className="text-white/40 text-sm mt-0.5">{projects.length} total projects</p>
        </div>
        {canEdit && <Button icon={<Plus size={15} />} onClick={openCreate}>New Project</Button>}
      </div>

      <LoadError message={loadError} onRetry={reload} />

      <div className="flex items-center gap-3 flex-wrap">
        <SearchInput value={search} onChange={setSearch} placeholder="Search projects…" />
        <select aria-label="Status filter" className="input w-40" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">All Statuses</option>
          {PROJECT_STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {loading ? <LoadingSpinner /> : filtered.length === 0 ? (
        <EmptyState icon={<Briefcase size={32} />} title="No projects found" message="Create your first project to start tracking work."
          action={canEdit ? <Button icon={<Plus size={15} />} onClick={openCreate} size="sm">New Project</Button> : undefined} />
      ) : (
        <div className="card overflow-hidden">
          <Table headers={['Project', 'Client', 'Status', 'Priority', 'Progress', 'Budget', 'Deadline', 'Actions']}>
            {filtered.map(p => (
              <tr key={p.id} className="table-row">
                <td className="td">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-accent-400/10 flex items-center justify-center shrink-0">
                      <Briefcase size={14} className="text-accent-400" />
                    </div>
                    <Link to={`/projects/${p.id}`} className="font-medium text-white hover:text-brand-400 transition-colors">{p.title}</Link>
                  </div>
                </td>
                <td className="td">
                  {p.clientId ? (
                    <Link to={`/clients/${p.clientId}`} className="text-white/50 hover:text-brand-400 transition-colors text-xs">{clientName(p)}</Link>
                  ) : <span className="text-white/30">—</span>}
                </td>
                <td className="td"><Badge status={p.status} /></td>
                <td className="td"><Badge status={p.priority} /></td>
                <td className="td w-32">
                  <div className="flex items-center gap-2">
                    <ProgressBar value={p.progress} className="flex-1" />
                    <span className="text-xs text-white/40 shrink-0">{p.progress || 0}%</span>
                  </div>
                </td>
                <td className="td text-white/60 text-xs">{formatCurrency(p.budget)}</td>
                <td className="td">
                  <span className="text-xs text-white/40 flex items-center gap-1">
                    <Calendar size={11} />{formatDate(p.endDate)}
                  </span>
                </td>
                <td className="td">
                  <div className="flex gap-1">
                    <Link to={`/projects/${p.id}`} title="Open" className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-brand-400 transition-colors"><ExternalLink size={13} /></Link>
                    {canEdit && (
                      <>
                        <button onClick={() => openEdit(p)} title="Edit" className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white transition-colors"><Pencil size={13} /></button>
                        <button onClick={() => setDeleteTarget(p)} title="Delete" className="p-1.5 hover:bg-danger/10 rounded text-white/30 hover:text-danger transition-colors"><Trash2 size={13} /></button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}

      <ProjectForm open={modalOpen} project={editing} clients={clients} people={people} saving={saving}
        onClose={() => setModalOpen(false)} onSave={(data) => void save(data)} />

      <ConfirmDialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={handleDelete}
        title="Delete Project" message={`Delete "${deleteTarget?.title}" and all its tasks? This cannot be undone.`} loading={saving} />
    </div>
  )
}
