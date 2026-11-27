import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd'
import { useToast } from '@/hooks/useToast'
import { api } from '@/lib/api'
import { StageDialog } from './LeadDialogs'
import { dateTime, Header, memberName, QueryState, STAGES, stageLabel, useApi, useLeadSettings, useMembers, type Stage } from './shared'

function Column({ stage, onMove }: { stage: Stage; onMove: (lead: any, to: string) => void }) {
  const settings = useLeadSettings()
  const members = useMembers()
  const leads = useApi<any>(['pipeline', stage], '/leads', { status: stage, pageSize: 50 })
  return (
    <Droppable droppableId={stage}>
      {(drop, snapshot) => (
        <section aria-label={stageLabel(settings.data, stage)} ref={drop.innerRef} {...drop.droppableProps}
          className={`card w-64 shrink-0 p-2 flex flex-col gap-2 ${snapshot.isDraggingOver ? 'ring-1 ring-brand-500' : ''}`}>
          <h2 className="px-1 text-sm font-semibold text-theme">{stageLabel(settings.data, stage)} {leads.data && <span className="text-theme-faint">{leads.data.items.length}{leads.data.nextCursor ? '+' : ''}</span>}</h2>
          <QueryState query={leads}>
            {(page) => (
              <>
                {page.items.map((lead: any, index: number) => (
                  <Draggable key={lead.id} draggableId={lead.id} index={index} isDragDisabled={!lead.allowedStatuses.length}>
                    {(drag) => (
                      <article ref={drag.innerRef} {...drag.draggableProps} {...drag.dragHandleProps}
                        className="rounded-lg p-2 text-sm bg-brand-500/5" style={{ ...drag.draggableProps.style, border: '1px solid var(--border-soft)' }}>
                        <Link to={`/leads/${lead.id}`} className="font-medium text-theme">{lead.company}</Link>
                        <div className="text-xs text-theme-faint">{lead.name} · {memberName(members.data?.items, lead.assignedTo)} · score {lead.score}</div>
                        {lead.nextFollowUpAt && <div className={`text-xs ${lead.overdue ? 'text-danger' : 'text-theme-faint'}`}>{dateTime(lead.nextFollowUpAt)}</div>}
                        {lead.allowedStatuses.length > 0 && (
                          <select aria-label={`Move ${lead.company}`} className="input mt-1 text-xs py-1" value="" onChange={(e) => e.target.value && onMove(lead, e.target.value)}>
                            <option value="">Move to…</option>
                            {lead.allowedStatuses.map((s: string) => <option key={s} value={s}>{stageLabel(settings.data, s)}</option>)}
                          </select>
                        )}
                      </article>
                    )}
                  </Draggable>
                ))}
                {drop.placeholder}
              </>
            )}
          </QueryState>
        </section>
      )}
    </Droppable>
  )
}

/**
 * A card only moves after the server accepts the transition, so a rejected or
 * cancelled move leaves it in its original column.
 */
export function PipelinePage() {
  const settings = useLeadSettings()
  const toast = useToast()
  const [move, setMove] = useState<any>(null)
  const open = (lead: any, to: string) => {
    if (!lead.allowedStatuses.includes(to)) {
      toast.error('Move not allowed', `${lead.company} cannot move to ${stageLabel(settings.data, to)}.`)
      return
    }
    // The chosen target is listed first so the dialog opens on it.
    setMove({ ...lead, allowedStatuses: [to, ...lead.allowedStatuses.filter((s: string) => s !== to)] })
  }
  const onDragEnd = async ({ draggableId, source, destination }: DropResult) => {
    if (!destination || destination.droppableId === source.droppableId) return
    try {
      // Re-read so the move is validated against the latest revision.
      open(await api.get(`/leads/${draggableId}`), destination.droppableId)
    } catch (error: any) {
      toast.error('Could not move the lead', error.message)
    }
  }
  const order: Stage[] = settings.data?.stageOrder ?? STAGES
  return (
    <div className="flex flex-col gap-4 animate-in">
      <Header title="Pipeline" subtitle="Drag a card, or use its “Move to” list. Keyboard: focus a card, press space, use the arrow keys." />
      <DragDropContext onDragEnd={onDragEnd}>
        <div className="flex gap-3 overflow-x-auto pb-3">{order.map((stage) => <Column key={stage} stage={stage} onMove={open} />)}</div>
      </DragDropContext>
      {move && <StageDialog lead={move} reopen={false} onClose={() => setMove(null)} />}
    </div>
  )
}
