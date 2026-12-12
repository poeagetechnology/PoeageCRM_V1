import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { Button, Modal, Input, Select, Textarea } from '@/components/ui'
import { numberField } from '@/lib/forms'
import { statusLabels } from '@/lib/utils'
import type { Task, Project } from '@/types'

export const TASK_STATUS_OPTIONS = ['todo', 'in_progress', 'review', 'done'].map(v => ({ value: v, label: statusLabels[v] }))
export const PRIORITY_OPTIONS = ['low', 'medium', 'high', 'critical'].map(v => ({ value: v, label: statusLabels[v] }))
const TYPE_OPTIONS = ['development', 'design', 'content', 'qa', 'meeting', 'other'].map(v => ({ value: v, label: v === 'qa' ? 'QA' : v.charAt(0).toUpperCase() + v.slice(1) }))

export type TaskForm = Omit<Task, 'id' | 'createdAt' | 'updatedAt'>
export interface Person { uid: string; displayName: string }

const blank = {
  title: '', description: '', projectId: '', assigneeName: '', status: 'todo' as Task['status'], priority: 'medium' as const,
  type: 'development' as const, startDate: '', dueDate: '', estimatedHours: 0, spentHours: 0,
}

export function TaskModal({ open, task, initial, projects, people, saving, onClose, onSave }: {
  open: boolean
  /** The task being edited, or null for a new one. */
  task: Task | null
  initial?: Partial<TaskForm>
  /** Shows a project picker. Omit on a project's own page. */
  projects?: Project[]
  people: Person[]
  saving: boolean
  onClose: () => void
  onSave: (data: TaskForm) => void
}) {
  const { register, handleSubmit, reset, getValues, formState: { errors } } = useForm<TaskForm>()

  useEffect(() => {
    if (open) reset({ ...blank, ...initial, ...task })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task])

  const submit = (data: TaskForm) => {
    const name = (data.assigneeName || '').trim()
    // Link the sign-in account when the name is a member's.
    const member = people.find(p => p.displayName.toLowerCase() === name.toLowerCase())
    onSave({ ...data, title: data.title.trim(), assigneeName: name, assigneeId: member?.uid ?? '' })
  }

  return (
    <Modal open={open} onClose={onClose} title={task ? 'Edit Task' : 'New Task'} size="lg">
      <form onSubmit={handleSubmit(submit)} className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <Input label="Task Title" placeholder="Implement login page" error={errors.title?.message}
            {...register('title', { validate: v => Boolean(v?.trim()) || 'Required' })} />
        </div>
        <div className="col-span-2">
          <Textarea label="Description" placeholder="Task details…" {...register('description')} />
        </div>
        {projects && (
          <Select label="Project" options={projects.map(p => ({ value: p.id, label: p.title }))} placeholder="No project" {...register('projectId')} />
        )}
        <Input label="Assignee" placeholder="Team member name" list="task-assignees" autoComplete="off" {...register('assigneeName')} />
        <datalist id="task-assignees">
          {people.map(p => <option key={p.uid} value={p.displayName} />)}
        </datalist>
        <Select label="Status" options={TASK_STATUS_OPTIONS} {...register('status')} />
        <Select label="Priority" options={PRIORITY_OPTIONS} {...register('priority')} />
        <Select label="Type" options={TYPE_OPTIONS} {...register('type')} />
        <Input label="Start Date" type="date" {...register('startDate')} />
        <Input label="Due Date" type="date" error={errors.dueDate?.message}
          {...register('dueDate', { validate: v => !v || !getValues('startDate') || v >= getValues('startDate')! || 'Due date is before the start date' })} />
        <Input label="Estimated Hours" type="number" min="0" step="any" {...register('estimatedHours', numberField)} />
        <Input label="Spent Hours" type="number" min="0" step="any" {...register('spentHours', numberField)} />
        <div className="col-span-2 flex justify-end gap-2 pt-2">
          <Button variant="secondary" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>{task ? 'Save Changes' : 'Create Task'}</Button>
        </div>
      </form>
    </Modal>
  )
}
