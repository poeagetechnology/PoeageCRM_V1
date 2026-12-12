import { useState, useRef, useEffect } from 'react'
import { MessageSquare, Search, Send, AlertCircle, Phone, CheckCheck, Star, CalendarPlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Avatar, Modal } from '@/components/ui'
import { LoadError } from '@/components/LoadError'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useChats } from '@/hooks/useChats'
import { useLoader } from '@/hooks/useLoader'
import { useToast } from '@/hooks/useToast'
import { chatService, getDirectChatId, type WorkspaceChatMember, type ChatMessageRecord, type ChatStatus, type ChatSummary } from '@/services/chatService'
import { calendarService, employeesService } from '@/services/firestoreService'
import { access } from '@/lib/access'
import { addDays, localDate, localTime } from '@/lib/dates'
import { errorMessage } from '@/lib/errors'

type ConvTag = 'billing' | 'support' | 'design' | 'bug' | 'feature' | 'follow-up' | 'urgent'

const STATUS_COLORS: Record<ChatStatus, string> = {
  open: 'bg-green-500/20 text-green-400',
  closed: 'bg-white/10 text-white/40',
  'follow-up': 'bg-yellow-500/20 text-yellow-400',
}

const TAG_COLORS: Record<ConvTag, string> = {
  billing: 'bg-blue-500/20 text-blue-400',
  support: 'bg-purple-500/20 text-purple-400',
  design: 'bg-pink-500/20 text-pink-400',
  bug: 'bg-red-500/20 text-red-400',
  feature: 'bg-brand-500/20 text-brand-400',
  'follow-up': 'bg-yellow-500/20 text-yellow-400',
  urgent: 'bg-orange-500/20 text-orange-400',
}

const ALL_TAGS = Object.keys(TAG_COLORS) as ConvTag[]

const roleLabel = (role: string) => (role === 'hr' ? 'HR' : role.replace(/_/g, ' '))

function when(date: Date | null) {
  if (!date) return ''
  return localDate(date) === localDate()
    ? date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function MessagingPage() {
  const { user } = useAuthStore()
  const { error: showError, success } = useToast()
  const { chats, error: chatsError } = useChats()
  const [members, setMembers] = useState<WorkspaceChatMember[]>([])
  const [phones, setPhones] = useState<Record<string, string>>({})
  const [selectedId, setSelectedId] = useState('')
  const [readyChatId, setReadyChatId] = useState('')
  const [messages, setMessages] = useState<ChatMessageRecord[]>([])
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState<ChatStatus | ''>('')
  const [filterTag, setFilterTag] = useState<ConvTag | ''>('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [urgent, setUrgent] = useState(false)
  const [followUpOpen, setFollowUpOpen] = useState(false)
  const [followUp, setFollowUp] = useState({ message: '', phone: '', date: '', time: '10:00' })
  const [savingFollowUp, setSavingFollowUp] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const { loading, error: loadError, reload } = useLoader(async () => {
    const all = await chatService.getWorkspaceMembers()
    setMembers(all.filter((m) => m.uid !== user?.uid))
    // Phone numbers come from the employee directory, which not every role may read.
    if (!access.isSales(user?.role)) {
      const staff = await employeesService.getAll().catch(() => [])
      setPhones(Object.fromEntries(staff.filter((e) => e.phone).map((e) => [(e.email || '').toLowerCase(), e.phone!])))
    }
  })

  const chatFor = (memberId: string): ChatSummary | undefined =>
    user ? chats.find((c) => c.id === getDirectChatId(user.uid, memberId)) : undefined

  const selected = members.find((m) => m.uid === selectedId) ?? null
  const selectedChat = selected ? chatFor(selected.uid) : undefined
  const chatId = selected && user ? getDirectChatId(user.uid, selected.uid) : ''
  const ready = Boolean(chatId) && readyChatId === chatId
  const status: ChatStatus = selectedChat?.status ?? 'open'
  const text = drafts[selectedId] ?? ''

  // Create the conversation on first use, then follow its messages.
  useEffect(() => {
    setMessages([])
    setReadyChatId('')
    if (!selected) return
    let cancelled = false
    let stop: (() => void) | undefined
    chatService.ensureDirectChat(selected)
      .then((id) => {
        if (cancelled) return
        setReadyChatId(id)
        stop = chatService.subscribeMessages(id, setMessages, (e) => showError('Could not load messages', errorMessage(e)))
      })
      .catch((e) => showError('Could not open the conversation', errorMessage(e)))
    return () => { cancelled = true; stop?.() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.uid])

  // Anything that arrives in the open conversation counts as read.
  const unread = selectedChat?.unread ?? 0
  useEffect(() => {
    if (ready && unread > 0) chatService.markRead(chatId).catch(() => undefined)
  }, [ready, chatId, unread])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'nearest' })
  }, [messages])

  useEffect(() => {
    if (ready) inputRef.current?.focus()
  }, [ready])

  const term = search.toLowerCase()
  const visible = members
    .map((member) => ({ member, chat: chatFor(member.uid) }))
    .filter(({ member, chat }) =>
      (!term || [member.displayName, member.email, member.department ?? ''].some((v) => v.toLowerCase().includes(term))) &&
      (!filterStatus || (chat?.status ?? 'open') === filterStatus) &&
      (!filterTag || Boolean(chat?.tags.includes(filterTag))))
    // Starred first, then the most recent conversation.
    .sort((a, b) =>
      Number(b.chat?.starred ?? false) - Number(a.chat?.starred ?? false) ||
      (b.chat?.lastMessageAt?.getTime() ?? 0) - (a.chat?.lastMessageAt?.getTime() ?? 0))

  const send = () => {
    if (!text.trim() || !selected || !ready) return
    const to = selected.uid
    const body = text
    // Clear at once so a second Enter cannot send it again; restore it if the send fails.
    setDrafts((d) => ({ ...d, [to]: '' }))
    setUrgent(false)
    chatService.sendMessage(chatId, to, body, urgent).catch((e) => {
      setDrafts((d) => ({ ...d, [to]: d[to] || body }))
      showError('Message not sent', errorMessage(e))
    })
  }

  const change = (action: Promise<unknown>) => action.catch((e) => showError('Could not update the conversation', errorMessage(e)))

  const openFollowUp = () => {
    if (!selected) return
    setFollowUp({
      message: `Hi ${selected.displayName}, following up on our conversation. Please let me know if you have any questions!`,
      phone: phones[selected.email.toLowerCase()] ?? '',
      date: localDate(addDays(new Date(), 1)),
      time: '10:00',
    })
    setFollowUpOpen(true)
  }

  const scheduleFollowUp = async () => {
    if (!selected || !followUp.date) return
    setSavingFollowUp(true)
    try {
      await calendarService.create({
        title: `Follow up with ${selected.displayName}`,
        type: 'follow-up',
        date: followUp.date,
        time: followUp.time || localTime(new Date()),
        client: '',
        assignee: user?.displayName ?? '',
        notes: followUp.message,
      })
      if (ready) await chatService.setStatus(chatId, 'follow-up')
      setFollowUpOpen(false)
      success('Follow-up scheduled', 'It is on the calendar.')
    } catch (e) {
      showError('Could not schedule the follow-up', errorMessage(e))
    } finally {
      setSavingFollowUp(false)
    }
  }

  const phoneDigits = followUp.phone.replace(/\D/g, '')
  const sendViaWhatsApp = () => {
    window.open(`https://wa.me/${phoneDigits}?text=${encodeURIComponent(followUp.message)}`, '_blank', 'noopener')
    setFollowUpOpen(false)
  }

  return (
    <div className="flex flex-col h-full animate-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Messaging Hub</h1>
          <p className="text-white/40 text-sm mt-0.5">Direct messages with your team</p>
        </div>
      </div>

      <LoadError message={loadError || chatsError} onRetry={reload} />

      <div className="flex gap-4" style={{ height: 'calc(100vh - 210px)', minHeight: 500 }}>
        <div className="w-80 shrink-0 flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30 pointer-events-none" />
              <input className="input pl-8 text-xs py-2" placeholder="Search by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <select aria-label="Status filter" className="input text-xs py-1.5 flex-1" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as ChatStatus | '')}>
                <option value="">All Status</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="follow-up">Follow-up</option>
              </select>
              <select aria-label="Tag filter" className="input text-xs py-1.5 flex-1" value={filterTag} onChange={(e) => setFilterTag(e.target.value as ConvTag | '')}>
                <option value="">All Tags</option>
                {ALL_TAGS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1 overflow-y-auto flex-1 -mx-1 px-1">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2 text-white/20">
                <MessageSquare size={28} />
                <p className="text-sm">Loading employees...</p>
              </div>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2 text-white/20 text-center">
                <MessageSquare size={28} />
                <p className="text-sm">{members.length === 0 ? 'No teammates yet. Invite them from the Employees page.' : 'No conversations'}</p>
              </div>
            ) : visible.map(({ member, chat }) => (
              <button key={member.uid} onClick={() => setSelectedId(member.uid)}
                className={cn('flex items-start gap-3 p-3 rounded-xl text-left transition-all border w-full',
                  selectedId === member.uid ? 'bg-brand-500/10 border-brand-500/20' : 'border-transparent hover:bg-white/5 hover:border-white/5')}>
                <Avatar name={member.displayName} size="md" className="shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className={cn('text-sm font-medium truncate', chat?.unread ? 'text-white' : 'text-white/70')}>{member.displayName}</span>
                    <span className="text-[10px] text-white/25 shrink-0 ml-2">{when(chat?.lastMessageAt ?? null)}</span>
                  </div>
                  <div className="text-[10px] text-white/35 truncate mb-1 capitalize">{roleLabel(member.role)}</div>
                  <div className={cn('text-xs truncate', chat?.unread ? 'text-white/70' : 'text-white/40')}>
                    {chat?.lastMessage ? `${chat.lastSenderId === user?.uid ? 'You: ' : ''}${chat.lastMessage}` : 'Start a conversation'}
                  </div>
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    {chat?.starred && <Star size={10} className="text-yellow-400" fill="currentColor" />}
                    <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full capitalize', STATUS_COLORS[chat?.status ?? 'open'])}>{chat?.status ?? 'open'}</span>
                    {chat?.tags.slice(0, 2).map((t) => (
                      <span key={t} className={cn('text-[10px] px-1.5 py-0.5 rounded-full capitalize', TAG_COLORS[t as ConvTag])}>{t}</span>
                    ))}
                    {Boolean(chat?.unread) && (
                      <span className="ml-auto min-w-[18px] h-4 rounded-full bg-brand-500 text-white text-[10px] flex items-center justify-center px-1 font-semibold shrink-0">{chat!.unread}</span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {selected ? (
          <div className="flex-1 flex flex-col card overflow-hidden min-w-0">
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-white/5 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={selected.displayName} size="md" />
                <div className="min-w-0">
                  <div className="font-semibold text-white text-sm truncate">{selected.displayName}</div>
                  <div className="text-xs text-white/40 truncate capitalize">{roleLabel(selected.role)} <span className="normal-case">· {selected.email}</span></div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <select aria-label="Conversation status" disabled={!ready} value={status}
                  onChange={(e) => void change(chatService.setStatus(chatId, e.target.value as ChatStatus))}
                  className={cn('text-[11px] px-2 py-1 rounded-full capitalize border-0 outline-none cursor-pointer', STATUS_COLORS[status])}>
                  <option value="open">open</option>
                  <option value="closed">closed</option>
                  <option value="follow-up">follow-up</option>
                </select>
                <button onClick={openFollowUp} title="Schedule follow-up" className="p-2 rounded-lg hover:bg-green-500/10 text-white/30 hover:text-green-400 transition-colors">
                  <Phone size={14} />
                </button>
                <button disabled={!ready} onClick={() => void change(chatService.setStarred(chatId, !selectedChat?.starred))}
                  title={selectedChat?.starred ? 'Unstar conversation' : 'Star conversation'}
                  className={cn('p-2 rounded-lg hover:bg-white/10 transition-colors', selectedChat?.starred ? 'text-yellow-400' : 'text-white/30 hover:text-white')}>
                  <Star size={14} fill={selectedChat?.starred ? 'currentColor' : 'none'} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3">
              {ready && messages.length === 0 && <p className="text-center text-sm text-white/25 my-auto">No messages yet. Say hello.</p>}
              {messages.map((msg) => {
                const own = msg.senderId === user?.uid
                return (
                  <div key={msg.id} className={cn('flex gap-2.5', own ? 'flex-row-reverse' : 'flex-row')}>
                    {!own && <Avatar name={msg.senderName} size="sm" className="shrink-0 mt-auto" />}
                    <div className={cn('max-w-[68%] flex flex-col gap-1', own ? 'items-end' : 'items-start')}>
                      <div className={cn('px-4 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words',
                        own ? 'bg-brand-500 text-white rounded-br-sm' : 'bg-white/5 border border-white/10 text-white/85 rounded-bl-sm',
                        msg.priority === 'urgent' && 'ring-2 ring-orange-400')}>{msg.text}</div>
                      <div className="flex items-center gap-1 text-[10px] text-white/25 px-1">
                        {msg.priority === 'urgent' && <span className="text-orange-400">Urgent ·</span>}
                        {own && <CheckCheck size={10} className="text-brand-300" />}
                        {when(msg.createdAt) || 'Sending…'}
                      </div>
                    </div>
                  </div>
                )
              })}
              <div ref={messagesEndRef} />
            </div>

            <div className="px-4 py-3.5 border-t border-white/5 shrink-0">
              <div className="flex items-center gap-1.5 mb-2.5 flex-wrap">
                <span className="text-[10px] text-white/25 mr-1">Conversation tags:</span>
                {ALL_TAGS.map((t) => {
                  const on = Boolean(selectedChat?.tags.includes(t))
                  return (
                    <button key={t} disabled={!ready} aria-pressed={on} onClick={() => void change(chatService.setTag(chatId, t, !on))}
                      className={cn('text-[10px] px-2 py-0.5 rounded-full border transition-all capitalize',
                        on ? cn(TAG_COLORS[t], 'border-current') : 'border-white/10 text-white/30 hover:border-white/20 hover:text-white/50')}>
                      {t}
                    </button>
                  )
                })}
                <button onClick={() => setUrgent((v) => !v)} aria-pressed={urgent} title="Mark the next message urgent"
                  className={cn('ml-auto text-[10px] px-2 py-0.5 rounded-full border flex items-center gap-1 transition-all',
                    urgent ? 'border-orange-500/50 text-orange-400 bg-orange-500/10' : 'border-white/10 text-white/25 hover:border-white/20')}>
                  <AlertCircle size={9} />
                  {urgent ? 'Urgent' : 'Normal'}
                </button>
              </div>
              <div className="flex gap-2">
                <input ref={inputRef} className="input flex-1 text-sm py-2.5" placeholder="Type a message…" maxLength={4000} value={text}
                  onChange={(e) => setDrafts((d) => ({ ...d, [selected.uid]: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
                <button onClick={send} disabled={!text.trim() || !ready}
                  className="px-4 py-2.5 bg-brand-500 hover:bg-brand-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg transition-colors flex items-center gap-2 text-sm font-medium active:scale-95">
                  <Send size={14} /> Send
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 card flex items-center justify-center">
            <div className="text-center text-white/20 flex flex-col items-center gap-3">
              <MessageSquare size={40} />
              <p className="text-sm">Select a conversation to start chatting</p>
            </div>
          </div>
        )}
      </div>

      <Modal open={followUpOpen} onClose={() => setFollowUpOpen(false)} title="Schedule Follow-up" size="md">
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="label">Message</span>
            <textarea className="input resize-none" rows={3} value={followUp.message} onChange={(e) => setFollowUp((f) => ({ ...f, message: e.target.value }))} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="label">Date</span>
              <input type="date" className="input" min={localDate()} value={followUp.date} onChange={(e) => setFollowUp((f) => ({ ...f, date: e.target.value }))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">Time</span>
              <input type="time" className="input" value={followUp.time} onChange={(e) => setFollowUp((f) => ({ ...f, time: e.target.value }))} />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="label">WhatsApp number (with country code)</span>
            <input className="input" inputMode="tel" placeholder="+91 98765 43210" value={followUp.phone} onChange={(e) => setFollowUp((f) => ({ ...f, phone: e.target.value }))} />
          </label>
          <div className="flex justify-end gap-2 flex-wrap">
            <button onClick={() => setFollowUpOpen(false)} className="btn-secondary">Cancel</button>
            <button onClick={sendViaWhatsApp} disabled={phoneDigits.length < 8}
              className="flex items-center gap-2 px-4 py-2 bg-green-500 hover:bg-green-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium">
              <Phone size={14} /> Open WhatsApp now
            </button>
            <button onClick={() => void scheduleFollowUp()} disabled={!followUp.date || savingFollowUp} className="btn-primary">
              <CalendarPlus size={14} /> {savingFollowUp ? 'Scheduling…' : 'Add to calendar'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
