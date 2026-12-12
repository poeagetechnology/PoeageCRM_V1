import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd'
import { Pencil, Trash2 } from 'lucide-react'
import { Badge, ProgressBar } from '@/components/ui'
import { formatDate } from '@/lib/utils'
import { localDate } from '@/lib/dates'
import type { Task } from '@/types'

export const BOARD_COLUMNS: { key: Task['status']; label: string; accent: string }[] = [
  { key: 'todo', label: 'To Do', accent: 'border-white/10' },
  { key: 'in_progress', label: 'In Progress', accent: 'border-brand-500/30' },
  { key: 'review', label: 'Review', accent: 'border-accent-400/30' },
  { key: 'done', label: 'Done', accent: 'border-success/30' },
]

export function TaskBoard({ tasks, canEdit, projectName, onMove, onEdit, onDelete, onAdd }: {
  tasks: Task[]
  canEdit: boolean
  projectName?: (task: Task) => string | undefined
  onMove: (task: Task, status: Task['status']) => void
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  onAdd: (status: Task['status']) => void
}) {
  const onDragEnd = ({ draggableId, destination, source }: DropResult) => {
    if (!destination || destination.droppableId === source.droppableId) return
    const task = tasks.find(t => t.id === draggableId)
    if (task) onMove(task, destination.droppableId as Task['status'])
  }

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {BOARD_COLUMNS.map(col => {
          const items = tasks.filter(t => t.status === col.key)
          return (
            <Droppable key={col.key} droppableId={col.key}>
              {(drop, state) => (
                <div ref={drop.innerRef} {...drop.droppableProps}
                  className={`flex flex-col gap-2 p-3 bg-white/[0.02] rounded-xl border ${col.accent} min-h-32 ${state.isDraggingOver ? 'ring-1 ring-brand-500/40' : ''}`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-white/60 uppercase tracking-wider">{col.label}</span>
                    <span className="text-xs bg-white/10 text-white/40 rounded-full px-2 py-0.5">{items.length}</span>
                  </div>
                  {items.map((t, index) => (
                    <Draggable key={t.id} draggableId={t.id} index={index} isDragDisabled={!canEdit}>
                      {(drag) => (
                        <div ref={drag.innerRef} {...drag.draggableProps} {...drag.dragHandleProps}
                          className="card p-3 hover:border-white/10 group">
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <span className="text-sm font-medium text-white/80 line-clamp-2 flex-1">{t.title}</span>
                            {canEdit && (
                              <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                                <button onClick={() => onEdit(t)} title="Edit" className="p-1 hover:bg-white/10 rounded text-white/30 hover:text-white"><Pencil size={11} /></button>
                                <button onClick={() => onDelete(t)} title="Delete" className="p-1 hover:bg-danger/10 rounded text-white/30 hover:text-danger"><Trash2 size={11} /></button>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <Badge status={t.priority} />
                            {projectName?.(t) && <span className="text-xs text-white/20 truncate">{projectName(t)}</span>}
                          </div>
                          {t.assigneeName && <p className="text-xs text-white/30 mt-1.5">{t.assigneeName}</p>}
                          {t.dueDate && (
                            <p className={`text-xs mt-0.5 ${t.status !== 'done' && t.dueDate < localDate() ? 'text-danger' : 'text-white/20'}`}>
                              {formatDate(t.dueDate)}
                            </p>
                          )}
                          {t.estimatedHours > 0 && <ProgressBar value={(t.spentHours / t.estimatedHours) * 100} className="mt-2" />}
                        </div>
                      )}
                    </Draggable>
                  ))}
                  {drop.placeholder}
                  {canEdit && (
                    <button onClick={() => onAdd(col.key)} className="w-full p-2 rounded-lg border border-dashed border-white/10 text-white/20 hover:text-white/40 hover:border-white/20 text-xs transition-colors">
                      + Add task
                    </button>
                  )}
                </div>
              )}
            </Droppable>
          )
        })}
      </div>
    </DragDropContext>
  )
}
