import { useState, Fragment } from 'react'
import { ChevronLeft, ChevronRight, Plus, Calendar, Clock, User, Briefcase, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui'
import { Link } from 'react-router-dom'
import { useApi } from '@/features/leads/shared'

// ─── Types ───────────────────────────────────────────────
type EventType = 'meeting' | 'deadline' | 'follow-up' | 'review'

interface CalEvent {
  id: string
  title: string
  type: EventType
  date: string   // YYYY-MM-DD
  time: string   // HH:MM
  client: string
  assignee: string
  notes: string
  color: string
}

const EVENT_COLORS: Record<EventType, string> = {
  meeting:     '#3b82f6',
  deadline:    '#ef4444',
  'follow-up': '#f59e0b',
  review:      '#8b5cf6',
}

const EVENT_LABELS: Record<EventType, string> = {
  meeting:     'Meeting',
  deadline:    'Deadline',
  'follow-up': 'Follow-up',
  review:      'Review',
}

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
]

// ─── Mock events ─────────────────────────────────────────
const ymd = (d: Date) => d.toISOString().split('T')[0]
const today = new Date()
const ahead = (n: number) => { const d = new Date(today); d.setDate(d.getDate() + n); return ymd(d) }

const INITIAL_EVENTS: CalEvent[] = [
  { id: 'e1', title: 'Sprint Review',              type: 'review',     date: ahead(0),  time: '10:00', client: 'Riya Kapoor',  assignee: 'Arjun Mehta',  notes: 'Review Q4 sprint deliverables.', color: EVENT_COLORS.review },
  { id: 'e2', title: 'Client Onboarding Call',      type: 'meeting',    date: ahead(1),  time: '14:00', client: 'Suresh Iyer',  assignee: 'Priya Sharma', notes: 'Introduce team and project timeline.', color: EVENT_COLORS.meeting },
  { id: 'e3', title: 'E-Commerce Deadline',         type: 'deadline',   date: ahead(3),  time: '18:00', client: 'Meera Joshi',  assignee: 'Kiran Nair',   notes: 'Final delivery to staging.', color: EVENT_COLORS.deadline },
  { id: 'e4', title: 'Invoice Follow-up',           type: 'follow-up',  date: ahead(2),  time: '11:00', client: 'Riya Kapoor',  assignee: 'You',          notes: 'Chase payment for overdue invoice.', color: EVENT_COLORS['follow-up'] },
  { id: 'e5', title: 'Brand Redesign Review',       type: 'review',     date: ahead(5),  time: '16:00', client: 'Suresh Iyer',  assignee: 'Priya Sharma', notes: 'Final logo and brand guide sign-off.', color: EVENT_COLORS.review },
  { id: 'e6', title: 'Monthly Strategy Meeting',    type: 'meeting',    date: ahead(7),  time: '09:30', client: 'All Clients',  assignee: 'Team Lead',    notes: 'Q1 planning session.', color: EVENT_COLORS.meeting },
  { id: 'e7', title: 'SaaS Dashboard Launch',       type: 'deadline',   date: ahead(10), time: '23:59', client: 'Meera Joshi',  assignee: 'Kiran Nair',   notes: 'Production launch.', color: EVENT_COLORS.deadline },
  { id: 'e8', title: 'Proposal Follow-up',          type: 'follow-up',  date: ahead(4),  time: '13:00', client: 'New Lead',     assignee: 'You',          notes: 'Check if they received the proposal.', color: EVENT_COLORS['follow-up'] },
]

interface EventForm {
  title: string; type: EventType; date: string; time: string
  client: string; assignee: string; notes: string
}
const EMPTY_FORM: EventForm = { title: '', type: 'meeting', date: '', time: '10:00', client: '', assignee: '', notes: '' }

type FilterType = EventType | ''

export function CalendarPage() {
  const [view, setView] = useState<'month' | 'week'>('month')
  const [currentDate, setCurrentDate] = useState(new Date())
  const [localEvents, setEvents] = useState<CalEvent[]>(INITIAL_EVENTS)
  // Pending lead follow-ups are shown read-only. Their only completion state lives on the lead.
  const leadFollowUps = useApi<{ items: any[] }>(['calendar-follow-ups'], '/follow-ups', { pageSize: 100 })
  const pad = (n: number) => String(n).padStart(2, '0')
  const events: CalEvent[] = [
    ...localEvents,
    ...(leadFollowUps.data?.items ?? []).map((f): CalEvent => {
      const due = new Date(f.dueAt)
      return {
        id: `lead:${f.leadId}:${f.id}`, title: f.title, type: 'follow-up',
        date: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`,
        time: `${pad(due.getHours())}:${pad(due.getMinutes())}`,
        client: f.lead.company, assignee: '', notes: 'Lead follow-up. Complete or reschedule it on the lead.',
        color: EVENT_COLORS['follow-up'],
      }
    }),
  ]
  const [selectedEvent, setSelectedEvent] = useState<CalEvent | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<EventForm>({ ...EMPTY_FORM })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [filterType, setFilterType] = useState<FilterType>('')

  const year  = currentDate.getFullYear()
  const month = currentDate.getMonth()

  // ── Month grid ────────────────────────────────────────
  const firstDay      = new Date(year, month, 1).getDay()
  const daysInMonth   = new Date(year, month + 1, 0).getDate()
  const totalCells    = Math.ceil((firstDay + daysInMonth) / 7) * 7
  const todayStr      = ymd(new Date())

  const cellDate = (idx: number): string | null => {
    const day = idx - firstDay + 1
    if (day < 1 || day > daysInMonth) return null
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }

  const eventsOn = (date: string) =>
    events.filter(e => e.date === date && (filterType === '' || e.type === filterType))

  // ── Week grid ─────────────────────────────────────────
  const getWeekDates = () => {
    const d = new Date(currentDate)
    const start = new Date(d)
    start.setDate(d.getDate() - d.getDay())
    return Array.from({ length: 7 }, (_, i) => {
      const dd = new Date(start); dd.setDate(start.getDate() + i); return dd
    })
  }
  const HOURS = Array.from({ length: 13 }, (_, i) => i + 8)

  // ── Upcoming (next 7 days) ────────────────────────────
  const upcoming = events
    .filter(e => {
      const diff = (new Date(e.date).getTime() - Date.now()) / 86400000
      return diff >= -0.5 && diff <= 7
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    .slice(0, 8)

  const openAdd = (date: string) => {
    setEditingId(null)
    setForm({ ...EMPTY_FORM, date })
    setModalOpen(true)
  }

  const openEdit = (ev: CalEvent) => {
    setEditingId(ev.id)
    setForm({ title: ev.title, type: ev.type, date: ev.date, time: ev.time, client: ev.client, assignee: ev.assignee, notes: ev.notes })
    setModalOpen(true)
  }

  const saveEvent = () => {
    if (!form.title.trim() || !form.date) return
    const ev: CalEvent = {
      id: editingId ?? Date.now().toString(),
      ...form,
      color: EVENT_COLORS[form.type],
    }
    setEvents(p => editingId ? p.map(e => e.id === editingId ? ev : e) : [...p, ev])
    setModalOpen(false)
    setEditingId(null)
  }

  const deleteEvent = (id: string) => { setEvents(p => p.filter(e => e.id !== id)); setSelectedEvent(null) }

  const navMonth = (dir: number) => { const d = new Date(currentDate); d.setMonth(month + dir); setCurrentDate(d) }
  const navWeek  = (dir: number) => { const d = new Date(currentDate); d.setDate(d.getDate() + dir * 7); setCurrentDate(d) }

  const weekLabel = () => {
    const wk = getWeekDates()
    return `${wk[0].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${wk[6].toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
  }

  return (
    <div className="flex flex-col gap-4 animate-in">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Calendar</h1>
          <p className="text-white/40 text-sm mt-0.5">Schedule & track events</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Type filter chips */}
          <div className="flex items-center gap-1 flex-wrap">
            {(['', 'meeting', 'deadline', 'follow-up', 'review'] as FilterType[]).map(t => (
              <button key={t} onClick={() => setFilterType(t)}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-xs font-medium transition-all border capitalize',
                  filterType === t
                    ? t
                      ? 'border-current/40 font-semibold'
                      : 'bg-white/10 border-white/20 text-white'
                    : 'border-white/10 text-white/40 hover:text-white hover:border-white/20'
                )}
                style={filterType === t && t ? {
                  backgroundColor: EVENT_COLORS[t as EventType] + '28',
                  borderColor:     EVENT_COLORS[t as EventType] + '60',
                  color:           EVENT_COLORS[t as EventType],
                } : {}}>
                {t || 'All'}
              </button>
            ))}
          </div>

          {/* Month/Week toggle */}
          <div className="flex bg-surface-800 border border-white/10 rounded-lg p-0.5">
            {(['month', 'week'] as const).map(v => (
              <button key={v} onClick={() => setView(v)}
                className={cn('px-3 py-1.5 rounded text-xs font-medium transition-colors capitalize', view === v ? 'bg-brand-500 text-white' : 'text-white/40 hover:text-white')}>
                {v}
              </button>
            ))}
          </div>

          <button onClick={() => openAdd(todayStr)} className="btn-primary text-sm px-3 py-2 flex items-center gap-2">
            <Plus size={14} /> Add Event
          </button>
        </div>
      </div>

      <div className="flex gap-4">
        {/* ── Main Calendar ─────────────────────────── */}
        <div className="flex-1 card overflow-hidden min-w-0">
          {/* Navigation bar */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/5">
            <button onClick={() => view === 'month' ? navMonth(-1) : navWeek(-1)}
              className="p-1.5 hover:bg-white/10 rounded-lg transition-colors text-white/50 hover:text-white">
              <ChevronLeft size={16} />
            </button>
            <span className="font-semibold text-white text-sm">
              {view === 'month' ? `${MONTHS[month]} ${year}` : weekLabel()}
            </span>
            <button onClick={() => view === 'month' ? navMonth(1) : navWeek(1)}
              className="p-1.5 hover:bg-white/10 rounded-lg transition-colors text-white/50 hover:text-white">
              <ChevronRight size={16} />
            </button>
          </div>

          {view === 'month' ? (
            <>
              {/* Day-of-week header */}
              <div className="grid grid-cols-7 border-b border-white/5">
                {WEEKDAYS_SHORT.map(d => (
                  <div key={d} className="text-center py-2.5 text-[11px] font-medium text-white/30 uppercase tracking-wider">{d}</div>
                ))}
              </div>

              {/* Date grid */}
              <div className="grid grid-cols-7">
                {Array.from({ length: totalCells }, (_, i) => {
                  const date = cellDate(i)
                  const isToday = date === todayStr
                  const dayNum = date ? parseInt(date.split('-')[2]) : null
                  const dayEvs = date ? eventsOn(date) : []
                  const isWeekend = (i % 7 === 0 || i % 7 === 6)

                  return (
                    <div key={i}
                      onClick={() => date && openAdd(date)}
                      className={cn(
                        'min-h-[88px] border-r border-b border-white/[0.04] p-1.5 transition-colors',
                        date ? 'cursor-pointer hover:bg-white/[0.02]' : 'bg-white/[0.01]',
                        isWeekend && date ? 'bg-white/[0.015]' : '',
                        '(i+1) % 7 === 0 && border-r-0'
                      )}>
                      {dayNum && (
                        <>
                          <div className={cn(
                            'w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium mb-1 transition-colors',
                            isToday ? 'bg-brand-500 text-white' : isWeekend ? 'text-white/30' : 'text-white/45'
                          )}>{dayNum}</div>
                          <div className="flex flex-col gap-0.5">
                            {dayEvs.slice(0, 3).map(ev => (
                              <div key={ev.id}
                                onClick={e => { e.stopPropagation(); setSelectedEvent(ev) }}
                                className="px-1.5 py-0.5 rounded text-[10px] truncate cursor-pointer hover:brightness-125 transition-all font-medium leading-tight"
                                style={{ backgroundColor: ev.color + '22', color: ev.color }}>
                                {ev.time} {ev.title}
                              </div>
                            ))}
                            {dayEvs.length > 3 && (
                              <div className="text-[10px] text-white/25 px-1.5">+{dayEvs.length - 3} more</div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          ) : (
            /* ── Week View ──────────────────────────── */
            <div className="overflow-auto" style={{ maxHeight: 'calc(100vh - 300px)' }}>
              <div className="grid" style={{ gridTemplateColumns: '52px repeat(7, 1fr)', minWidth: 560 }}>
                {/* Week header */}
                <div className="sticky top-0 z-10 bg-surface-800 border-b border-white/5" />
                {getWeekDates().map((d, i) => {
                  const isToday = ymd(d) === todayStr
                  return (
                    <div key={i} className="sticky top-0 z-10 bg-surface-800 text-center py-3 border-b border-l border-white/5">
                      <div className="text-[10px] text-white/30 uppercase tracking-wider">{WEEKDAYS_SHORT[d.getDay()]}</div>
                      <div className={cn(
                        'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold mx-auto mt-1',
                        isToday ? 'bg-brand-500 text-white' : 'text-white/55'
                      )}>{d.getDate()}</div>
                    </div>
                  )
                })}

                {/* Hour slots */}
                {HOURS.map(hr => (
                  <Fragment key={hr}>
                    <div className="text-[10px] text-white/25 text-right pr-2.5 pt-2 border-b border-white/[0.04] h-14 shrink-0 select-none">
                      {hr < 12 ? `${hr}am` : hr === 12 ? '12pm' : `${hr - 12}pm`}
                    </div>
                    {getWeekDates().map((d, di) => {
                      const dateStr = ymd(d)
                      const hourEvs = events.filter(e =>
                        e.date === dateStr &&
                        parseInt(e.time.split(':')[0]) === hr &&
                        (filterType === '' || e.type === filterType)
                      )
                      return (
                        <div key={`${hr}-${di}`}
                          onClick={() => openAdd(dateStr)}
                          className="border-b border-l border-white/[0.04] h-14 p-0.5 cursor-pointer hover:bg-white/[0.015] transition-colors relative">
                          {hourEvs.map(ev => (
                            <div key={ev.id}
                              onClick={e => { e.stopPropagation(); setSelectedEvent(ev) }}
                              className="text-[10px] px-1.5 py-0.5 rounded truncate cursor-pointer absolute inset-x-0.5 top-0.5 hover:brightness-125 transition-all font-medium"
                              style={{ backgroundColor: ev.color + '28', color: ev.color, border: `1px solid ${ev.color}35` }}>
                              {ev.time} {ev.title}
                            </div>
                          ))}
                        </div>
                      )
                    })}
                  </Fragment>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── Right sidebar ─────────────────────────── */}
        <div className="w-64 shrink-0 flex flex-col gap-3">
          {/* Upcoming events */}
          <div className="card p-4">
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <Clock size={13} className="text-brand-400" /> Upcoming (7 days)
            </h3>
            {upcoming.length === 0 ? (
              <div className="text-white/25 text-xs text-center py-4">No upcoming events</div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {upcoming.map(ev => (
                  <button key={ev.id} onClick={() => setSelectedEvent(ev)}
                    className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-white/5 transition-colors text-left w-full border border-white/[0.04] hover:border-white/10">
                    <div className="w-1 rounded-full self-stretch shrink-0 mt-0.5" style={{ backgroundColor: ev.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white/80 truncate">{ev.title}</div>
                      <div className="text-[10px] text-white/35 mt-0.5">
                        {new Date(ev.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · {ev.time}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Legend */}
          <div className="card p-4">
            <h3 className="text-[10px] font-medium text-white/35 uppercase tracking-wider mb-3">Event Types</h3>
            <div className="flex flex-col gap-2">
              {(Object.entries(EVENT_LABELS) as [EventType, string][]).map(([type, label]) => (
                <div key={type} className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: EVENT_COLORS[type] }} />
                  <span className="text-xs text-white/50">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Event detail overlay ──────────────────────── */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setSelectedEvent(null)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative card p-5 w-full max-w-sm shadow-2xl animate-in" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: selectedEvent.color + '22' }}>
                  <Calendar size={18} style={{ color: selectedEvent.color }} />
                </div>
                <div>
                  <div className="font-semibold text-white text-sm">{selectedEvent.title}</div>
                  <div className="text-xs font-medium" style={{ color: selectedEvent.color }}>{EVENT_LABELS[selectedEvent.type]}</div>
                </div>
              </div>
              <button onClick={() => setSelectedEvent(null)} className="p-1 hover:bg-white/10 rounded text-white/40 hover:text-white transition-colors"><X size={14} /></button>
            </div>
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex items-center gap-2 text-white/50">
                <Clock size={13} className="shrink-0" />
                {new Date(selectedEvent.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} · {selectedEvent.time}
              </div>
              {selectedEvent.client && (
                <div className="flex items-center gap-2 text-white/50"><User size={13} className="shrink-0" />{selectedEvent.client}</div>
              )}
              {selectedEvent.assignee && (
                <div className="flex items-center gap-2 text-white/50"><Briefcase size={13} className="shrink-0" />{selectedEvent.assignee}</div>
              )}
              {selectedEvent.notes && (
                <p className="text-white/35 text-xs mt-1 leading-relaxed border-t border-white/5 pt-3">{selectedEvent.notes}</p>
              )}
            </div>
            <div className="flex gap-2 mt-4 pt-4 border-t border-white/5">
              {selectedEvent.id.startsWith('lead:') ? (
                <Link to={`/leads/${selectedEvent.id.split(':')[1]}`} className="flex-1 btn-secondary text-xs justify-center">Open lead</Link>
              ) : (
                <>
                  <button onClick={() => { openEdit(selectedEvent); setSelectedEvent(null) }}
                    className="flex-1 btn-secondary text-xs justify-center">Edit</button>
                  <button onClick={() => deleteEvent(selectedEvent.id)}
                    className="btn-danger text-xs">Delete</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Add / Edit modal ─────────────────────────── */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editingId ? 'Edit Event' : 'Add Event'} size="md">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label className="label">Title *</label>
            <input className="input" placeholder="e.g. Sprint Review" value={form.title}
              onChange={e => setForm(p => ({ ...p, title: e.target.value }))} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="label">Type</label>
              <select className="input" value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value as EventType }))}>
                {(Object.entries(EVENT_LABELS) as [EventType, string][]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Date *</label>
              <input type="date" className="input" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Time</label>
              <input type="time" className="input" value={form.time} onChange={e => setForm(p => ({ ...p, time: e.target.value }))} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Client</label>
              <input className="input" placeholder="Client name" value={form.client} onChange={e => setForm(p => ({ ...p, client: e.target.value }))} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Assignee</label>
            <input className="input" placeholder="Assigned to" value={form.assignee} onChange={e => setForm(p => ({ ...p, assignee: e.target.value }))} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Notes</label>
            <textarea className="input resize-none" rows={2} value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button onClick={saveEvent} disabled={!form.title.trim() || !form.date}
              className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed">
              {editingId ? 'Save Changes' : 'Add Event'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
