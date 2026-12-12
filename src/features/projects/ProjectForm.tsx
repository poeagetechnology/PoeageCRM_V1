import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { Button, Modal, Input, Select, Textarea } from '@/components/ui'
import { numberField } from '@/lib/forms'
import { statusLabels } from '@/lib/utils'
import type { Project, Client } from '@/types'
import type { Person } from '@/features/tasks/TaskModal'

export const PROJECT_STATUS_OPTIONS = ['planning', 'active', 'on_hold', 'completed', 'cancelled'].map(v => ({ value: v, label: statusLabels[v] }))
const PRIORITY_OPTIONS = ['low', 'medium', 'high', 'critical'].map(v => ({ value: v, label: statusLabels[v] }))
const TYPE_OPTIONS = [{ value: 'fixed', label: 'Fixed Price' }, { value: 'hourly', label: 'Hourly' }, { value: 'retainer', label: 'Retainer' }]

export type ProjectFormData = Omit<Project, 'id' | 'createdAt' | 'updatedAt' | 'teamMemberIds'>

const blank = {
  title: '', description: '', clientId: '', projectManagerId: '', type: 'fixed' as const, status: 'planning' as const,
  priority: 'medium' as const, startDate: '', endDate: '', budget: 0, spent: 0, progress: 0,
}

export function ProjectForm({ open, project, clients, people, saving, onClose, onSave }: {
  open: boolean
  project: Project | null
  clients: Client[]
  people: Person[]
  saving: boolean
  onClose: () => void
  onSave: (data: ProjectFormData) => void
}) {
  const { register, handleSubmit, reset, getValues, formState: { errors } } = useForm<ProjectFormData>()

  useEffect(() => {
    if (open) reset({ ...blank, ...project })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project])

  const submit = (data: ProjectFormData) => onSave({
    ...data,
    title: data.title.trim(),
    clientName: clients.find(c => c.id === data.clientId)?.name || '',
    projectManagerName: people.find(p => p.uid === data.projectManagerId)?.displayName || '',
    progress: Math.min(100, Math.max(0, data.progress)),
  })

  return (
    <Modal open={open} onClose={onClose} title={project ? 'Edit Project' : 'New Project'} size="xl">
      <form onSubmit={handleSubmit(submit)} className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <Input label="Project Title" placeholder="Website Redesign" error={errors.title?.message}
            {...register('title', { validate: v => Boolean(v?.trim()) || 'Required' })} />
        </div>
        <div className="col-span-2">
          <Textarea label="Description" placeholder="Brief project description…" {...register('description')} />
        </div>
        <Select label="Client" options={clients.map(c => ({ value: c.id, label: c.company ? `${c.name} — ${c.company}` : c.name }))} placeholder="No client" {...register('clientId')} />
        <Select label="Project Manager" options={people.map(p => ({ value: p.uid, label: p.displayName }))} placeholder="Unassigned" {...register('projectManagerId')} />
        <Select label="Type" options={TYPE_OPTIONS} {...register('type')} />
        <Select label="Status" options={PROJECT_STATUS_OPTIONS} {...register('status')} />
        <Select label="Priority" options={PRIORITY_OPTIONS} {...register('priority')} />
        <Input label="Progress (%)" type="number" min="0" max="100" {...register('progress', numberField)} />
        <Input label="Start Date" type="date" {...register('startDate')} />
        <Input label="End Date" type="date" error={errors.endDate?.message}
          {...register('endDate', { validate: v => !v || !getValues('startDate') || v >= getValues('startDate') || 'End date is before the start date' })} />
        <Input label="Budget (₹)" type="number" min="0" step="any" {...register('budget', numberField)} />
        <Input label="Spent (₹)" type="number" min="0" step="any" {...register('spent', numberField)} />
        <div className="col-span-2 flex justify-end gap-2 pt-2">
          <Button variant="secondary" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>{project ? 'Save Changes' : 'Create Project'}</Button>
        </div>
      </form>
    </Modal>
  )
}
