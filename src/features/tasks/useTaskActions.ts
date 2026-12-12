// Create, edit, move and delete tasks; shared by the Tasks page and a project's page.
import { useState, type Dispatch, type SetStateAction } from 'react'
import { useToast } from '@/hooks/useToast'
import { tasksService } from '@/services/firestoreService'
import { errorMessage } from '@/lib/errors'
import type { Task } from '@/types'
import type { TaskForm } from './TaskModal'

export function useTaskActions(setTasks: Dispatch<SetStateAction<Task[]>>, reload: () => Promise<void>) {
  const [modal, setModal] = useState<{ task: Task | null; initial?: Partial<TaskForm> } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null)
  const [saving, setSaving] = useState(false)
  const { error: showError, success } = useToast()

  const save = async (data: TaskForm) => {
    setSaving(true)
    try {
      if (modal?.task) await tasksService.update(modal.task.id, data)
      else await tasksService.create(data)
      setModal(null)
      success('Task saved')
      await reload()
    } catch (e) {
      showError('Could not save the task', errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const move = async (task: Task, status: Task['status']) => {
    // Show the move at once; put it back if the save fails.
    setTasks(list => list.map(t => (t.id === task.id ? { ...t, status } : t)))
    try {
      await tasksService.update(task.id, { status })
    } catch (e) {
      setTasks(list => list.map(t => (t.id === task.id ? { ...t, status: task.status } : t)))
      showError('Could not move the task', errorMessage(e))
    }
  }

  const remove = async () => {
    if (!deleteTarget) return
    setSaving(true)
    try {
      await tasksService.delete(deleteTarget.id)
      setDeleteTarget(null)
      success('Task deleted')
      await reload()
    } catch (e) {
      showError('Could not delete the task', errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return { modal, setModal, deleteTarget, setDeleteTarget, saving, save, move, remove }
}
