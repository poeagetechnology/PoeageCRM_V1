import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckSquare, Plus, Pencil, Trash2 } from 'lucide-react'
import { Button, Badge, SearchInput, ConfirmDialog, EmptyState, LoadingSpinner, Table } from '@/components/ui'
import { LoadError } from '@/components/LoadError'
import { tasksService, projectsService } from '@/services/firestoreService'
import { chatService } from '@/services/chatService'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useLoader } from '@/hooks/useLoader'
import { access } from '@/lib/access'
import { formatDate } from '@/lib/utils'
import type { Task, Project } from '@/types'
import { TaskBoard } from './TaskBoard'
import { TaskModal, TASK_STATUS_OPTIONS, PRIORITY_OPTIONS, type Person } from './TaskModal'
import { useTaskActions } from './useTaskActions'

export function TasksPage() {
  const role = useAuthStore((s) => s.user?.role)
  const userId = useAuthStore((s) => s.user?.uid)
  const canEdit = access.writeCrm(role)
  const [tasks, setTasks] = useState<Task[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterPriority, setFilterPriority] = useState('')
  const [filterProject, setFilterProject] = useState('')
  const [mineOnly, setMineOnly] = useState(false)
  const [view, setView] = useState<'table' | 'kanban'>('kanban')

  const { loading, error, reload } = useLoader(async () => {
    const [t, p, members] = await Promise.all([tasksService.getAll(), projectsService.getAll(), chatService.getWorkspaceMembers()])
    setTasks(t)
    setProjects(p)
    setPeople(members)
  })
  const actions = useTaskActions(setTasks, reload)

  // A renamed project shows its current name.
  const projectName = (t: Task) => projects.find(p => p.id === t.projectId)?.title ?? t.projectName
  const withProject = (data: Parameters<typeof actions.save>[0]) =>
    ({ ...data, projectName: projects.find(p => p.id === data.projectId)?.title || '' })

  const term = search.toLowerCase()
  const filtered = tasks.filter(t =>
    ((t.title || '').toLowerCase().includes(term) || (t.assigneeName || '').toLowerCase().includes(term)) &&
    (!filterStatus || t.status === filterStatus) &&
    (!filterPriority || t.priority === filterPriority) &&
    (!filterProject || t.projectId === filterProject) &&
    (!mineOnly || t.assigneeId === userId))

  const openCreate = (status: Task['status'] = 'todo') =>
    actions.setModal({ task: null, initial: { status, projectId: filterProject } })

  if (loading) return <LoadingSpinner />

  return (
    <div className="flex flex-col gap-6 animate-in">
      <div className="page-header flex-wrap gap-3">
        <div>
          <h1 className="page-title">Tasks</h1>
          <p className="text-white/40 text-sm mt-0.5">{tasks.length} total tasks</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-surface-800 border border-white/10 rounded-lg p-0.5">
            <button onClick={() => setView('kanban')} className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${view === 'kanban' ? 'bg-brand-500 text-white' : 'text-white/40 hover:text-white'}`}>Kanban</button>
            <button onClick={() => setView('table')} className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${view === 'table' ? 'bg-brand-500 text-white' : 'text-white/40 hover:text-white'}`}>Table</button>
          </div>
          {canEdit && <Button icon={<Plus size={15} />} onClick={() => openCreate()}>New Task</Button>}
        </div>
      </div>

      <LoadError message={error} onRetry={reload} />

      <div className="flex items-center gap-3 flex-wrap">
        <SearchInput value={search} onChange={setSearch} placeholder="Search tasks…" />
        <select aria-label="Project filter" className="input w-48" value={filterProject} onChange={e => setFilterProject(e.target.value)}>
          <option value="">All Projects</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
        <select aria-label="Status filter" className="input w-36" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">All Statuses</option>
          {TASK_STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select aria-label="Priority filter" className="input w-36" value={filterPriority} onChange={e => setFilterPriority(e.target.value)}>
          <option value="">All Priorities</option>
          {PRIORITY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-theme-soft cursor-pointer">
          <input type="checkbox" checked={mineOnly} onChange={e => setMineOnly(e.target.checked)} className="w-4 h-4 accent-blue-500" />
          My tasks
        </label>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<CheckSquare size={32} />} title="No tasks found" message="Create tasks to track your team's work."
          action={canEdit ? <Button icon={<Plus size={15} />} onClick={() => openCreate()} size="sm">New Task</Button> : undefined} />
      ) : view === 'kanban' ? (
        <TaskBoard tasks={filtered} canEdit={canEdit} projectName={projectName} onMove={actions.move}
          onEdit={(task) => actions.setModal({ task })} onDelete={actions.setDeleteTarget} onAdd={openCreate} />
      ) : (
        <div className="card overflow-hidden">
          <Table headers={['Task', 'Project', 'Status', 'Priority', 'Assignee', 'Due', 'Hours', ...(canEdit ? ['Actions'] : [])]}>
            {filtered.map(t => (
              <tr key={t.id} className="table-row">
                <td className="td font-medium text-white max-w-xs truncate">{t.title}</td>
                <td className="td">
                  {t.projectId ? <Link to={`/projects/${t.projectId}`} className="text-xs text-brand-400 hover:text-brand-300">{projectName(t)}</Link> : <span className="text-white/30">—</span>}
                </td>
                <td className="td"><Badge status={t.status} /></td>
                <td className="td"><Badge status={t.priority} /></td>
                <td className="td text-white/50 text-xs">{t.assigneeName || '—'}</td>
                <td className="td text-white/40 text-xs">{formatDate(t.dueDate)}</td>
                <td className="td text-xs text-white/50">{t.spentHours || 0}h / {t.estimatedHours || 0}h</td>
                {canEdit && (
                  <td className="td">
                    <div className="flex gap-1">
                      <button onClick={() => actions.setModal({ task: t })} title="Edit" className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white transition-colors"><Pencil size={12} /></button>
                      <button onClick={() => actions.setDeleteTarget(t)} title="Delete" className="p-1.5 hover:bg-danger/10 rounded text-white/30 hover:text-danger transition-colors"><Trash2 size={12} /></button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </Table>
        </div>
      )}

      <TaskModal open={actions.modal !== null} task={actions.modal?.task ?? null} initial={actions.modal?.initial}
        projects={projects} people={people} saving={actions.saving}
        onClose={() => actions.setModal(null)} onSave={(data) => void actions.save(withProject(data))} />

      <ConfirmDialog open={!!actions.deleteTarget} onClose={() => actions.setDeleteTarget(null)} onConfirm={actions.remove}
        title="Delete Task" message={`Delete "${actions.deleteTarget?.title}"?`} loading={actions.saving} />
    </div>
  )
}
