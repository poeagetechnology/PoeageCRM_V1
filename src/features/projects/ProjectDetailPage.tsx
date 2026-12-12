import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { ArrowLeft, Briefcase, Calendar, IndianRupee, Plus, Pencil, Trash2 } from 'lucide-react'
import { projectsService, tasksService, clientsService } from '@/services/firestoreService'
import { chatService } from '@/services/chatService'
import { Button, Badge, LoadingSpinner, ProgressBar, Table, ConfirmDialog } from '@/components/ui'
import { LoadError } from '@/components/LoadError'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useLoader } from '@/hooks/useLoader'
import { useToast } from '@/hooks/useToast'
import { access } from '@/lib/access'
import { errorMessage } from '@/lib/errors'
import { formatDate, formatCurrency } from '@/lib/utils'
import type { Project, Task, Client } from '@/types'
import { TaskBoard, BOARD_COLUMNS } from '@/features/tasks/TaskBoard'
import { TaskModal, type Person } from '@/features/tasks/TaskModal'
import { useTaskActions } from '@/features/tasks/useTaskActions'
import { ProjectForm, type ProjectFormData } from './ProjectForm'

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>()
  const canEdit = access.writeCrm(useAuthStore((s) => s.user?.role))
  const [project, setProject] = useState<Project | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [activeTab, setActiveTab] = useState<'tasks' | 'overview' | 'kanban'>('overview')
  const [editOpen, setEditOpen] = useState(false)
  const [savingProject, setSavingProject] = useState(false)
  const { success, error: showError } = useToast()

  const { loading, error, reload } = useLoader(async () => {
    if (!id) return
    const [p, t, c, members] = await Promise.all([
      projectsService.getById(id),
      tasksService.getAll([tasksService.where('projectId', '==', id)]),
      clientsService.getAll(),
      chatService.getWorkspaceMembers(),
    ])
    setProject(p)
    setTasks(t)
    setClients(c)
    setPeople(members)
  })
  const actions = useTaskActions(setTasks, reload)

  useEffect(() => { void reload() }, [id, reload])

  const saveProject = async (data: ProjectFormData) => {
    if (!project) return
    setSavingProject(true)
    try {
      await projectsService.update(project.id, data)
      setEditOpen(false)
      success('Project saved')
      await reload()
    } catch (e) {
      showError('Could not save the project', errorMessage(e))
    } finally {
      setSavingProject(false)
    }
  }

  if (loading) return <LoadingSpinner />
  if (error) return <LoadError message={error} onRetry={reload} />
  if (!project) return <div className="text-white/40 text-center py-20">Project not found</div>

  const byStatus = (status: Task['status']) => tasks.filter(t => t.status === status)
  const clientName = clients.find(c => c.id === project.clientId)?.name ?? project.clientName
  const openTaskModal = (task?: Task, status?: Task['status']) =>
    actions.setModal({ task: task ?? null, initial: status ? { status } : undefined })
  const done = byStatus('done').length

  return (
    <div className="flex flex-col gap-6 animate-in">
      <div>
        <Link to="/projects" className="inline-flex items-center gap-1.5 text-sm text-white/40 hover:text-white transition-colors mb-4">
          <ArrowLeft size={14} /> Back to Projects
        </Link>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-xl bg-accent-400/10 flex items-center justify-center border border-accent-400/20">
              <Briefcase size={24} className="text-accent-400" />
            </div>
            <div>
              <h1 className="page-title">{project.title}</h1>
              <p className="text-white/40 text-sm">
                {clientName || 'No client assigned'}{project.projectManagerName ? ` · Managed by ${project.projectManagerName}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge status={project.priority} />
            <Badge status={project.status} />
            {canEdit && <Button size="sm" variant="secondary" icon={<Pencil size={12} />} onClick={() => setEditOpen(true)}>Edit Project</Button>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Budget', value: formatCurrency(project.budget), icon: <IndianRupee size={15} /> },
          { label: 'Spent', value: formatCurrency(project.spent), icon: <IndianRupee size={15} /> },
          { label: 'Start Date', value: formatDate(project.startDate), icon: <Calendar size={15} /> },
          { label: 'Deadline', value: formatDate(project.endDate), icon: <Calendar size={15} /> },
        ].map(s => (
          <div key={s.label} className="card p-4">
            <div className="flex items-center gap-2 text-white/30 text-xs mb-1">{s.icon}{s.label}</div>
            <div className="font-semibold text-white">{s.value}</div>
          </div>
        ))}
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-white">Overall Progress</span>
          <span className="text-sm font-bold text-white">{project.progress || 0}%</span>
        </div>
        <ProgressBar value={project.progress} className="h-2" />
        <div className="flex justify-between mt-2 text-xs text-white/30">
          <span>{done} of {tasks.length} tasks completed</span>
          <span>{byStatus('in_progress').length} in progress</span>
        </div>
      </div>

      <div className="flex gap-1 border-b border-white/5">
        {(['overview', 'tasks', 'kanban'] as const).map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium capitalize transition-colors border-b-2 -mb-px ${activeTab === tab ? 'text-white border-brand-500' : 'text-white/40 border-transparent hover:text-white/70'}`}>
            {tab}
          </button>
        ))}
        {canEdit && (
          <div className="ml-auto pb-1">
            <Button size="sm" icon={<Plus size={13} />} onClick={() => openTaskModal()}>Add Task</Button>
          </div>
        )}
      </div>

      {activeTab === 'overview' && (
        <div className="card p-6">
          <h3 className="font-semibold text-white mb-3">Description</h3>
          <p className="text-white/50 text-sm whitespace-pre-wrap">{project.description || 'No description provided.'}</p>
          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
            {BOARD_COLUMNS.map(col => (
              <div key={col.key} className="text-center p-3 bg-white/5 rounded-lg">
                <div className="text-xl font-bold text-white">{byStatus(col.key).length}</div>
                <div className="text-xs text-white/40 mt-0.5">{col.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'tasks' && (
        <div className="card overflow-hidden">
          {tasks.length === 0 ? (
            <div className="py-12 text-center text-white/30 text-sm">No tasks yet. Add the first one!</div>
          ) : (
            <Table headers={['Task', 'Status', 'Priority', 'Type', 'Assignee', 'Due Date', 'Hours', ...(canEdit ? ['Actions'] : [])]}>
              {tasks.map(t => (
                <tr key={t.id} className="table-row">
                  <td className="td font-medium text-white max-w-xs truncate">{t.title}</td>
                  <td className="td"><Badge status={t.status} /></td>
                  <td className="td"><Badge status={t.priority} /></td>
                  <td className="td text-white/50 text-xs capitalize">{t.type}</td>
                  <td className="td text-white/50 text-xs">{t.assigneeName || '—'}</td>
                  <td className="td text-white/40 text-xs">{formatDate(t.dueDate)}</td>
                  <td className="td text-xs text-white/50">{t.spentHours || 0}h / {t.estimatedHours || 0}h</td>
                  {canEdit && (
                    <td className="td">
                      <div className="flex gap-1">
                        <button onClick={() => openTaskModal(t)} title="Edit" className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white transition-colors"><Pencil size={12} /></button>
                        <button onClick={() => actions.setDeleteTarget(t)} title="Delete" className="p-1.5 hover:bg-danger/10 rounded text-white/30 hover:text-danger transition-colors"><Trash2 size={12} /></button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </Table>
          )}
        </div>
      )}

      {activeTab === 'kanban' && (
        <TaskBoard tasks={tasks} canEdit={canEdit} onMove={actions.move} onEdit={(t) => openTaskModal(t)}
          onDelete={actions.setDeleteTarget} onAdd={(status) => openTaskModal(undefined, status)} />
      )}

      <TaskModal open={actions.modal !== null} task={actions.modal?.task ?? null} initial={actions.modal?.initial}
        people={people} saving={actions.saving} onClose={() => actions.setModal(null)}
        onSave={(data) => void actions.save({ ...data, projectId: project.id, projectName: project.title })} />

      <ProjectForm open={editOpen} project={project} clients={clients} people={people} saving={savingProject}
        onClose={() => setEditOpen(false)} onSave={(data) => void saveProject(data)} />

      <ConfirmDialog open={!!actions.deleteTarget} onClose={() => actions.setDeleteTarget(null)} onConfirm={actions.remove}
        title="Delete Task" message={`Delete task "${actions.deleteTarget?.title}"?`} loading={actions.saving} />
    </div>
  )
}
