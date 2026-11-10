import { useState, useRef, useEffect } from 'react'
import {
  MessageSquare, Search, Send, AlertCircle, X, Phone,
  CheckCheck, User, Briefcase, Star,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Avatar, Modal } from '@/components/ui'

// ─── Types ───────────────────────────────────────────────
type TabType = 'developers' | 'clients'
type ConvStatus = 'open' | 'closed' | 'follow-up'
type Priority = 'normal' | 'urgent'
type ConvTag = 'billing' | 'support' | 'design' | 'bug' | 'feature' | 'follow-up' | 'urgent'

interface ChatMessage {
  id: string
  senderId: string
  senderName: string
  text: string
  timestamp: string
  isOwn: boolean
}

interface Conversation {
  id: string
  type: TabType
  contactName: string
  contactRole: string
  projectName: string
  status: ConvStatus
  lastMessage: string
  lastTime: string
  unread: number
  tags: ConvTag[]
  messages: ChatMessage[]
  phone?: string
}

// ─── Mock Data ───────────────────────────────────────────
const MOCK_CONVERSATIONS: Conversation[] = [
  {
    id: 'c1', type: 'developers', contactName: 'Arjun Mehta', contactRole: 'Lead Developer',
    projectName: 'E-Commerce Platform', status: 'open', lastMessage: 'I pushed the fix to staging.',
    lastTime: '10:42 AM', unread: 3, tags: ['bug', 'feature'], phone: '+919876543210',
    messages: [
      { id: 'm1', senderId: 'arjun', senderName: 'Arjun Mehta', text: 'Hey, the cart bug is fixed on dev branch.', timestamp: '10:30 AM', isOwn: false },
      { id: 'm2', senderId: 'me', senderName: 'You', text: 'Great! Can you push it to staging?', timestamp: '10:35 AM', isOwn: true },
      { id: 'm3', senderId: 'arjun', senderName: 'Arjun Mehta', text: 'I pushed the fix to staging.', timestamp: '10:42 AM', isOwn: false },
    ],
  },
  {
    id: 'c2', type: 'developers', contactName: 'Priya Sharma', contactRole: 'UI/UX Designer',
    projectName: 'Brand Redesign', status: 'follow-up', lastMessage: 'Mockups ready for review.',
    lastTime: 'Yesterday', unread: 1, tags: ['design', 'follow-up'], phone: '+919123456789',
    messages: [
      { id: 'm1', senderId: 'priya', senderName: 'Priya Sharma', text: 'I finished the homepage mockup!', timestamp: 'Yesterday 3:00 PM', isOwn: false },
      { id: 'm2', senderId: 'me', senderName: 'You', text: 'Looks amazing! Let me get client feedback.', timestamp: 'Yesterday 3:15 PM', isOwn: true },
      { id: 'm3', senderId: 'priya', senderName: 'Priya Sharma', text: 'Mockups ready for review.', timestamp: 'Yesterday 4:00 PM', isOwn: false },
    ],
  },
  {
    id: 'c3', type: 'developers', contactName: 'Kiran Nair', contactRole: 'Backend Engineer',
    projectName: 'SaaS Dashboard', status: 'open', lastMessage: 'API latency is down to 80ms.',
    lastTime: 'Mon', unread: 0, tags: ['feature'],
    messages: [
      { id: 'm1', senderId: 'kiran', senderName: 'Kiran Nair', text: 'I optimized the DB queries.', timestamp: 'Mon 11:00 AM', isOwn: false },
      { id: 'm2', senderId: 'me', senderName: 'You', text: "What's the current latency?", timestamp: 'Mon 11:05 AM', isOwn: true },
      { id: 'm3', senderId: 'kiran', senderName: 'Kiran Nair', text: 'API latency is down to 80ms.', timestamp: 'Mon 11:10 AM', isOwn: false },
    ],
  },
  {
    id: 'c4', type: 'clients', contactName: 'Riya Kapoor', contactRole: 'CEO',
    projectName: 'Mobile App MVP', status: 'open', lastMessage: 'When can we expect the beta?',
    lastTime: '9:15 AM', unread: 2, tags: ['support'], phone: '+919988776655',
    messages: [
      { id: 'm1', senderId: 'riya', senderName: 'Riya Kapoor', text: 'Hi! Any update on the mobile app timeline?', timestamp: '9:00 AM', isOwn: false },
      { id: 'm2', senderId: 'me', senderName: 'You', text: "We're on track for end of month.", timestamp: '9:10 AM', isOwn: true },
      { id: 'm3', senderId: 'riya', senderName: 'Riya Kapoor', text: 'When can we expect the beta?', timestamp: '9:15 AM', isOwn: false },
    ],
  },
  {
    id: 'c5', type: 'clients', contactName: 'Suresh Iyer', contactRole: 'Marketing Director',
    projectName: 'Campaign Analytics', status: 'follow-up', lastMessage: 'Invoice looks good, will pay by Friday.',
    lastTime: 'Yesterday', unread: 0, tags: ['billing', 'follow-up'], phone: '+918877665544',
    messages: [
      { id: 'm1', senderId: 'suresh', senderName: 'Suresh Iyer', text: 'Invoice received. Looks good.', timestamp: 'Yesterday 2:00 PM', isOwn: false },
      { id: 'm2', senderId: 'me', senderName: 'You', text: 'Payment due by Friday, please.', timestamp: 'Yesterday 2:30 PM', isOwn: true },
      { id: 'm3', senderId: 'suresh', senderName: 'Suresh Iyer', text: 'Invoice looks good, will pay by Friday.', timestamp: 'Yesterday 2:45 PM', isOwn: false },
    ],
  },
  {
    id: 'c6', type: 'clients', contactName: 'Meera Joshi', contactRole: 'CTO',
    projectName: 'ERP Integration', status: 'closed', lastMessage: 'Project completed. Thanks!',
    lastTime: 'Dec 12', unread: 0, tags: ['feature'],
    messages: [
      { id: 'm1', senderId: 'meera', senderName: 'Meera Joshi', text: 'Everything is working perfectly.', timestamp: 'Dec 12 4:00 PM', isOwn: false },
      { id: 'm2', senderId: 'me', senderName: 'You', text: 'Glad to hear that! Let us know if you need anything.', timestamp: 'Dec 12 4:10 PM', isOwn: true },
      { id: 'm3', senderId: 'meera', senderName: 'Meera Joshi', text: 'Project completed. Thanks!', timestamp: 'Dec 12 4:15 PM', isOwn: false },
    ],
  },
]

const STATUS_COLORS: Record<ConvStatus, string> = {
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

const ALL_TAGS: ConvTag[] = ['billing', 'support', 'design', 'bug', 'feature', 'follow-up', 'urgent']

export function MessagingPage() {
  const [activeTab, setActiveTab] = useState<TabType>('developers')
  const [conversations, setConversations] = useState<Conversation[]>(MOCK_CONVERSATIONS)
  const [selectedConvId, setSelectedConvId] = useState<string>('c1')
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState<ConvStatus | ''>('')
  const [filterTag, setFilterTag] = useState<ConvTag | ''>('')
  const [messageText, setMessageText] = useState('')
  const [selectedTags, setSelectedTags] = useState<ConvTag[]>([])
  const [priority, setPriority] = useState<Priority>('normal')
  const [waModalOpen, setWaModalOpen] = useState(false)
  const [waMessage, setWaMessage] = useState('')
  const [waDate, setWaDate] = useState('')
  const [waTime, setWaTime] = useState('')
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const selectedConv = conversations.find(c => c.id === selectedConvId) ?? null

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [selectedConvId, conversations])

  // Auto-select first conversation in the new tab
  const handleTabSwitch = (tab: TabType) => {
    setActiveTab(tab)
    setSearch('')
    setFilterStatus('')
    setFilterTag('')
    const first = conversations.find(c => c.type === tab)
    if (first) setSelectedConvId(first.id)
  }

  const visibleConvs = conversations.filter(c => {
    if (c.type !== activeTab) return false
    if (search && !c.contactName.toLowerCase().includes(search.toLowerCase()) &&
      !c.projectName.toLowerCase().includes(search.toLowerCase())) return false
    if (filterStatus && c.status !== filterStatus) return false
    if (filterTag && !c.tags.includes(filterTag as ConvTag)) return false
    return true
  })

  const unreadByTab = (tab: TabType) =>
    conversations.filter(c => c.type === tab).reduce((s, c) => s + c.unread, 0)

  const selectConv = (id: string) => {
    setSelectedConvId(id)
    setConversations(p => p.map(c => c.id === id ? { ...c, unread: 0 } : c))
    setTimeout(() => inputRef.current?.focus(), 100)
  }

  const sendMessage = () => {
    if (!messageText.trim() || !selectedConv) return
    const now = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
    const newMsg: ChatMessage = {
      id: Date.now().toString(), senderId: 'me', senderName: 'You',
      text: messageText.trim(), timestamp: now, isOwn: true,
    }
    setConversations(prev => prev.map(c =>
      c.id === selectedConv.id
        ? { ...c, messages: [...c.messages, newMsg], lastMessage: messageText.trim(), lastTime: 'Just now' }
        : c
    ))
    setMessageText('')
  }

  const openWaModal = (conv: Conversation) => {
    setWaMessage(`Hi ${conv.contactName}, following up regarding ${conv.projectName}. Please let me know if you have any questions!`)
    setWaDate(new Date(Date.now() + 86400000).toISOString().split('T')[0])
    setWaTime('10:00')
    setWaModalOpen(true)
  }

  const markFollowUp = () => {
    if (!selectedConv) return
    const updated = { ...selectedConv, status: 'follow-up' as ConvStatus, tags: [...new Set([...selectedConv.tags, 'follow-up' as ConvTag])] }
    setConversations(prev => prev.map(c => c.id === selectedConv.id ? updated : c))
    openWaModal(updated)
  }

  const sendViaWhatsApp = () => {
    if (!selectedConv?.phone) return
    window.open(`https://wa.me/${selectedConv.phone.replace(/\D/g, '')}?text=${encodeURIComponent(waMessage)}`, '_blank')
    setWaModalOpen(false)
  }

  return (
    <div className="flex flex-col h-full animate-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Messaging Hub</h1>
          <p className="text-white/40 text-sm mt-0.5">Team & client conversations</p>
        </div>
      </div>

      <div className="flex gap-4" style={{ height: 'calc(100vh - 210px)', minHeight: 500 }}>
        {/* ── Left sidebar ────────────────────────────── */}
        <div className="w-80 shrink-0 flex flex-col gap-3">

          {/* Tab switcher */}
          <div className="flex bg-surface-800 border border-white/10 rounded-xl p-1 gap-1">
            {(['developers', 'clients'] as TabType[]).map(tab => {
              const count = unreadByTab(tab)
              return (
                <button key={tab} onClick={() => handleTabSwitch(tab)}
                  className={cn(
                    'flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-medium transition-all capitalize',
                    activeTab === tab ? 'bg-brand-500 text-white shadow-glow-blue' : 'text-white/40 hover:text-white'
                  )}>
                  {tab === 'developers' ? <User size={13} /> : <Briefcase size={13} />}
                  {tab}
                  {count > 0 && (
                    <span className="min-w-[16px] h-4 rounded-full bg-danger text-white text-[10px] flex items-center justify-center px-1 font-semibold">
                      {count}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Filters */}
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30 pointer-events-none" />
              <input className="input pl-8 text-xs py-2" placeholder="Search by name or project…"
                value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <select className="input text-xs py-1.5 flex-1" value={filterStatus}
                onChange={e => setFilterStatus(e.target.value as ConvStatus | '')}>
                <option value="">All Status</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="follow-up">Follow-up</option>
              </select>
              <select className="input text-xs py-1.5 flex-1" value={filterTag}
                onChange={e => setFilterTag(e.target.value as ConvTag | '')}>
                <option value="">All Tags</option>
                {ALL_TAGS.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>

          {/* Conversation list */}
          <div className="flex flex-col gap-1 overflow-y-auto flex-1 -mx-1 px-1">
            {visibleConvs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2 text-white/20">
                <MessageSquare size={28} />
                <p className="text-sm">No conversations</p>
              </div>
            ) : visibleConvs.map(conv => (
              <button key={conv.id} onClick={() => selectConv(conv.id)}
                className={cn(
                  'flex items-start gap-3 p-3 rounded-xl text-left transition-all border w-full',
                  selectedConvId === conv.id
                    ? 'bg-brand-500/10 border-brand-500/20'
                    : 'border-transparent hover:bg-white/5 hover:border-white/5'
                )}>
                <div className="shrink-0 mt-0.5 relative">
                  <Avatar name={conv.contactName} size="md" />
                  {conv.status === 'open' && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-green-400 border-2 border-surface-800" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className={cn('text-sm font-medium truncate', conv.unread > 0 ? 'text-white' : 'text-white/70')}>{conv.contactName}</span>
                    <span className="text-[10px] text-white/25 shrink-0 ml-2">{conv.lastTime}</span>
                  </div>
                  <div className="text-[10px] text-white/35 truncate mb-1">{conv.projectName}</div>
                  <div className={cn('text-xs truncate', conv.unread > 0 ? 'text-white/70' : 'text-white/40')}>{conv.lastMessage}</div>
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full capitalize', STATUS_COLORS[conv.status])}>
                      {conv.status}
                    </span>
                    {conv.tags.slice(0, 1).map(t => (
                      <span key={t} className={cn('text-[10px] px-1.5 py-0.5 rounded-full capitalize', TAG_COLORS[t])}>{t}</span>
                    ))}
                    {conv.unread > 0 && (
                      <span className="ml-auto min-w-[18px] h-4 rounded-full bg-brand-500 text-white text-[10px] flex items-center justify-center px-1 font-semibold shrink-0">
                        {conv.unread}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* ── Chat panel ──────────────────────────────── */}
        {selectedConv ? (
          <div className="flex-1 flex flex-col card overflow-hidden min-w-0">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/5 shrink-0">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Avatar name={selectedConv.contactName} size="md" />
                  {selectedConv.status === 'open' && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-green-400 border-2 border-surface-800" />
                  )}
                </div>
                <div>
                  <div className="font-semibold text-white text-sm">{selectedConv.contactName}</div>
                  <div className="text-xs text-white/40">{selectedConv.contactRole} · {selectedConv.projectName}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={cn('text-[10px] px-2 py-1 rounded-full capitalize', STATUS_COLORS[selectedConv.status])}>
                  {selectedConv.status}
                </span>
                <button onClick={markFollowUp} title="Schedule WhatsApp Follow-up"
                  className="p-2 rounded-lg hover:bg-green-500/10 text-white/30 hover:text-green-400 transition-colors">
                  <Phone size={14} />
                </button>
                <button className="p-2 rounded-lg hover:bg-white/10 text-white/30 hover:text-white transition-colors">
                  <Star size={14} />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3">
              {selectedConv.messages.map(msg => (
                <div key={msg.id} className={cn('flex gap-2.5', msg.isOwn ? 'flex-row-reverse' : 'flex-row')}>
                  {!msg.isOwn && <Avatar name={msg.senderName} size="sm" className="shrink-0 mt-auto" />}
                  <div className={cn('max-w-[68%] flex flex-col gap-1', msg.isOwn ? 'items-end' : 'items-start')}>
                    <div className={cn(
                      'px-4 py-2.5 rounded-2xl text-sm leading-relaxed',
                      msg.isOwn
                        ? 'bg-brand-500 text-white rounded-br-sm'
                        : 'bg-white/5 border border-white/8 text-white/85 rounded-bl-sm'
                    )}>{msg.text}</div>
                    <div className="flex items-center gap-1 text-[10px] text-white/25 px-1">
                      {msg.isOwn && <CheckCheck size={10} className="text-brand-300" />}
                      {msg.timestamp}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <div className="px-4 py-3.5 border-t border-white/5 shrink-0">
              {/* Tag row */}
              <div className="flex items-center gap-1.5 mb-2.5 flex-wrap">
                <span className="text-[10px] text-white/25 mr-1">Tag:</span>
                {ALL_TAGS.map(t => (
                  <button key={t} onClick={() => setSelectedTags(p => p.includes(t) ? p.filter(x => x !== t) : [...p, t])}
                    className={cn(
                      'text-[10px] px-2 py-0.5 rounded-full border transition-all capitalize',
                      selectedTags.includes(t)
                        ? cn(TAG_COLORS[t], 'border-current/50')
                        : 'border-white/10 text-white/30 hover:border-white/20 hover:text-white/50'
                    )}>{t}</button>
                ))}
                <button onClick={() => setPriority(p => p === 'normal' ? 'urgent' : 'normal')}
                  className={cn(
                    'ml-auto text-[10px] px-2 py-0.5 rounded-full border flex items-center gap-1 transition-all',
                    priority === 'urgent'
                      ? 'border-orange-500/50 text-orange-400 bg-orange-500/10'
                      : 'border-white/10 text-white/25 hover:border-white/20'
                  )}>
                  <AlertCircle size={9} />
                  {priority === 'urgent' ? 'Urgent' : 'Normal'}
                </button>
              </div>
              {/* Input row */}
              <div className="flex gap-2">
                <input ref={inputRef}
                  className="input flex-1 text-sm py-2.5"
                  placeholder="Type a message…"
                  value={messageText}
                  onChange={e => setMessageText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } }}
                />
                <button onClick={sendMessage} disabled={!messageText.trim()}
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

      {/* WhatsApp Follow-up Modal */}
      <Modal open={waModalOpen} onClose={() => setWaModalOpen(false)} title="Schedule WhatsApp Follow-up" size="md">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2 p-3 bg-green-500/10 border border-green-500/20 rounded-lg">
            <Phone size={16} className="text-green-400 shrink-0" />
            <span className="text-sm text-green-400">
              Sending to <strong>{selectedConv?.contactName}</strong>
              {selectedConv?.phone && <span className="text-green-300/70"> ({selectedConv.phone})</span>}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Message</label>
            <textarea className="input resize-none" rows={4} value={waMessage} onChange={e => setWaMessage(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="label">Scheduled Date</label>
              <input type="date" className="input" value={waDate} onChange={e => setWaDate(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Time</label>
              <input type="time" className="input" value={waTime} onChange={e => setWaTime(e.target.value)} />
            </div>
          </div>
          {!selectedConv?.phone && (
            <p className="text-xs text-warning/80 bg-warning/10 border border-warning/20 rounded-lg px-3 py-2">
              No phone number on record for this contact.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setWaModalOpen(false)} className="btn-secondary">Cancel</button>
            <button onClick={sendViaWhatsApp} disabled={!selectedConv?.phone}
              className="flex items-center gap-2 px-4 py-2 bg-green-500 hover:bg-green-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium transition-colors active:scale-95">
              <Phone size={14} /> Open WhatsApp
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
