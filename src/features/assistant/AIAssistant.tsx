import { useState, useRef, useEffect } from 'react'
import { Mic, MicOff, Send, X, Bot, Settings, Zap, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Types ───────────────────────────────────────────────
interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

const QUICK_COMMANDS = [
  'Show overdue invoices',
  'Projects due this week?',
  'List active employees',
  'Summarize recent activity',
  'Who needs follow-up?',
]

const SYSTEM_PROMPT = `You are an AI assistant for PoeageCRM, a professional agency CRM.
You help users with: projects, clients, invoices, employees, attendance, and scheduling.

Current CRM snapshot:
- Clients: Riya Kapoor (Mobile App MVP), Suresh Iyer (Campaign Analytics), Meera Joshi (ERP Integration)
- Active Projects: E-Commerce Platform (65%), Brand Redesign (40%), SaaS Dashboard (80%)
- Overdue Invoice: INV-002 — Suresh Iyer — ₹53,100 (incl. GST)
- Team: Arjun Mehta (Lead Dev), Priya Sharma (Designer), Kiran Nair (Backend), Rajesh Rao (QA), Meena Das (Ops)
- Upcoming: E-Commerce deadline in 3 days, SaaS launch in 10 days

Be concise, professional, and structured. Use bullet points for lists.`

// ─── Waveform ─────────────────────────────────────────────
function Waveform() {
  return (
    <div className="flex items-center justify-center gap-0.5 h-5">
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className="w-0.5 rounded-full"
          style={{
            background: 'linear-gradient(to top, #4ecdc4, #7c6cf7)',
            animation: `waveBar 0.8s ease-in-out infinite alternate`,
            animationDelay: `${i * 0.08}s`,
            height: 4,
          }}
        />
      ))}
      <style>{`
        @keyframes waveBar {
          from { height: 4px;  opacity: 0.5; }
          to   { height: 18px; opacity: 1; }
        }
      `}</style>
    </div>
  )
}

// ─── Typing dots ──────────────────────────────────────────
function TypingDots() {
  return (
    <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl w-fit"
      style={{ background: 'rgba(124,108,247,0.12)', border: '1px solid rgba(124,108,247,0.2)' }}>
      {[0, 1, 2].map(i => (
        <div key={i} className="w-1.5 h-1.5 rounded-full bg-brand-400"
          style={{ animation: `typingBounce 1s ease-in-out infinite`, animationDelay: `${i * 0.18}s` }} />
      ))}
      <style>{`@keyframes typingBounce { 0%,60%,100% { transform:translateY(0) } 30% { transform:translateY(-5px) } }`}</style>
    </div>
  )
}

// ─── Message renderer ─────────────────────────────────────
function MessageContent({ text }: { text: string }) {
  return (
    <div className="space-y-0.5">
      {text.split('\n').map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />
        // Bold header: **...**
        const bold = line.match(/^\*\*(.+?)\*\*:?$/)
        if (bold) return <div key={i} className="font-semibold text-white text-xs mt-1.5 first:mt-0">{bold[1]}</div>
        // Bullet
        if (line.startsWith('• ') || line.startsWith('- ')) {
          const content = line.slice(2)
          return (
            <div key={i} className="flex gap-1.5 text-white/75 text-xs">
              <span className="text-brand-400 shrink-0 mt-px">•</span>
              <span dangerouslySetInnerHTML={{ __html: content.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>') }} />
            </div>
          )
        }
        // Italic note
        if (line.startsWith('_') && line.endsWith('_')) {
          return <div key={i} className="italic text-white/35 text-xs">{line.slice(1, -1)}</div>
        }
        return <div key={i} className="text-white/70 text-xs leading-relaxed"
          dangerouslySetInnerHTML={{ __html: line.replace(/\*\*(.+?)\*\*/g, '<strong class="text-white/90">$1</strong>') }} />
      })}
    </div>
  )
}

// ─── Simulated responses ──────────────────────────────────
const MOCK_REPLIES: Array<[RegExp, string]> = [
  [/overdue|invoice/i, `**Overdue Invoices (1)**\n\n• **INV-002** — Suresh Iyer\n  Amount: ₹53,100 (incl. 18% GST)\n  Due: Nov 24, 2025 — overdue by 22 days\n  Project: Campaign Analytics\n\nRecommendation: Send a payment reminder immediately.`],
  [/due this week|deadline|project.*due/i, `**Upcoming Project Deadlines**\n\n• **E-Commerce Platform** — 3 days remaining\n  Client: Meera Joshi · Progress: 65%\n  Assignee: Kiran Nair\n\n• **Invoice Follow-up** — tomorrow\n  Client: Riya Kapoor\n\nAction: Kiran needs to close 35% of work in 3 days — check if blockers exist.`],
  [/follow.?up|follow up/i, `**Active Follow-ups**\n\n• Suresh Iyer — Invoice INV-002 payment (22 days overdue)\n• Riya Kapoor — Mobile App beta ETA confirmation\n• New Lead — Proposal response pending\n\nScheduled WhatsApp reminders: 2 pending`],
  [/employee|team|staff/i, `**Active Employees (5)**\n\n• Arjun Mehta — Lead Developer · Engineering\n• Priya Sharma — UI/UX Designer · Design\n• Kiran Nair — Backend Engineer · Engineering\n• Rajesh Rao — QA Engineer · Engineering\n• Meena Das — Project Coordinator · Operations\n\nAll employees are currently active.`],
  [/summar|activit|overview/i, `**CRM Activity Summary**\n\n• **Projects:** 3 active, 1 completed this month\n• **Revenue:** ₹2.78L billed, ₹1.18L paid\n• **Overdue:** 1 invoice (₹53,100)\n• **Deadlines:** 2 in the next 7 days\n• **Team:** 5 active, attendance rate 92%\n• **Certifications:** 5 issued this quarter`],
]

function getMockReply(query: string): string {
  const match = MOCK_REPLIES.find(([re]) => re.test(query))
  return match
    ? match[1]
    : `I can help with that! Based on your CRM data:\n\n_Your query: "${query}"_\n\nFor full AI-powered answers, add your Anthropic API key via the ⚙️ settings button.`
}

// ─── Main component ───────────────────────────────────────
interface AIAssistantProps { apiKey: string }

export function AIAssistant({ apiKey }: AIAssistantProps) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([{
    id: '0', role: 'assistant',
    content: "Hi! I'm your CRM assistant.\n\nAsk me about projects, invoices, clients, or employees — or tap a quick command below.",
    timestamp: new Date(),
  }])
  const [input, setInput] = useState('')
  const [listening, setListening] = useState(false)
  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listenTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 150)
  }, [open])

  // cleanup listen timer on unmount
  useEffect(() => () => { if (listenTimer.current) clearTimeout(listenTimer.current) }, [])

  const sendMessage = async (text: string) => {
    const q = text.trim()
    if (!q || loading) return
    setInput('')
    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: q, timestamp: new Date() }
    setMessages(p => [...p, userMsg])
    setLoading(true)

    try {
      if (!apiKey) {
        await new Promise(r => setTimeout(r, 700 + Math.random() * 400))
        const reply = getMockReply(q)
        setMessages(p => [...p, { id: Date.now().toString(), role: 'assistant', content: reply, timestamp: new Date() }])
      } else {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: 'claude-sonnet-4-6',
            max_tokens: 1024,
            system: SYSTEM_PROMPT,
            messages: [
              ...messages.filter(m => m.id !== '0').map(m => ({ role: m.role, content: m.content })),
              { role: 'user', content: q },
            ],
          }),
        })
        if (!res.ok) throw new Error(`API error ${res.status}`)
        const data = await res.json()
        const reply = data.content?.[0]?.text ?? "Sorry, I couldn't process that."
        setMessages(p => [...p, { id: Date.now().toString(), role: 'assistant', content: reply, timestamp: new Date() }])
      }
    } catch (err) {
      setMessages(p => [...p, {
        id: Date.now().toString(), role: 'assistant',
        content: '⚠️ Network error. Check your connection or API key in settings.',
        timestamp: new Date(),
      }])
    } finally {
      setLoading(false)
    }
  }

  const toggleListen = () => {
    if (listening) {
      setListening(false)
      if (listenTimer.current) clearTimeout(listenTimer.current)
      return
    }
    setListening(true)
    const samples = QUICK_COMMANDS
    listenTimer.current = setTimeout(() => {
      setInput(samples[Math.floor(Math.random() * samples.length)])
      setListening(false)
    }, 2000)
  }

  const clearChat = () => setMessages([{
    id: '0', role: 'assistant',
    content: "Chat cleared. How can I help you?",
    timestamp: new Date(),
  }])

  return (
    <>
      {/* Floating Action Button */}
      <button
        onClick={() => setOpen(v => !v)}
        className="fixed bottom-6 right-6 z-50 w-12 h-12 rounded-full flex items-center justify-center shadow-2xl transition-all duration-200 hover:scale-110 active:scale-95"
        style={{
          background: 'linear-gradient(135deg,#7c6cf7,#4ecdc4)',
          boxShadow: '0 4px 24px rgba(124,108,247,0.45)',
          animation: open ? 'none' : 'fabPulse 3s ease-in-out infinite',
        }}>
        <style>{`
          @keyframes fabPulse {
            0%,100% { box-shadow: 0 4px 24px rgba(124,108,247,0.45); }
            50%      { box-shadow: 0 4px 32px rgba(124,108,247,0.7), 0 0 0 8px rgba(124,108,247,0.12); }
          }
        `}</style>
        {open ? <X size={18} className="text-white" /> : <Bot size={18} className="text-white" />}
      </button>

      {/* Panel */}
      <div
        className={cn(
          'fixed bottom-20 right-6 z-50 flex flex-col rounded-2xl shadow-2xl transition-all duration-300 ease-out',
          open ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 pointer-events-none scale-95'
        )}
        style={{
          width: 340, height: 500,
          backgroundColor: 'var(--card-bg)',
          border: '1px solid rgba(124,108,247,0.25)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
        }}>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 shrink-0 rounded-t-2xl"
          style={{ background: 'linear-gradient(135deg,rgba(124,108,247,0.18),rgba(78,205,196,0.1))', borderBottom: '1px solid rgba(124,108,247,0.15)' }}>
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
              style={{ background: 'linear-gradient(135deg,#7c6cf7,#4ecdc4)' }}>
              <Zap size={13} className="text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white leading-none">CRM Assistant</div>
              <div className="text-[10px] text-white/40 mt-0.5">{apiKey ? 'Claude AI · Ready' : 'Demo mode · Add API key'}</div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={clearChat} className="text-[10px] text-white/30 hover:text-white/60 px-1.5 py-1 rounded transition-colors">
              Clear
            </button>
            <button onClick={() => setOpen(false)} className="p-1 hover:bg-white/10 rounded text-white/40 hover:text-white transition-colors">
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
          {messages.map(msg => (
            <div key={msg.id} className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
              {msg.role === 'assistant' && (
                <div className="w-5 h-5 rounded-full shrink-0 mr-1.5 mt-0.5 flex items-center justify-center"
                  style={{ background: 'linear-gradient(135deg,#7c6cf7,#4ecdc4)' }}>
                  <Zap size={10} className="text-white" />
                </div>
              )}
              <div className={cn('max-w-[86%] px-3 py-2 rounded-2xl',
                msg.role === 'user'
                  ? 'bg-brand-500 text-white text-xs rounded-br-sm'
                  : 'rounded-bl-sm'
              )}
                style={msg.role === 'assistant' ? {
                  background: 'rgba(124,108,247,0.1)',
                  border: '1px solid rgba(124,108,247,0.18)',
                } : {}}>
                {msg.role === 'assistant'
                  ? <MessageContent text={msg.content} />
                  : <span className="text-xs">{msg.content}</span>
                }
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="w-5 h-5 rounded-full shrink-0 mr-1.5 mt-0.5 flex items-center justify-center"
                style={{ background: 'linear-gradient(135deg,#7c6cf7,#4ecdc4)' }}>
                <Zap size={10} className="text-white" />
              </div>
              <TypingDots />
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Quick commands */}
        <div className="px-3 pb-2 shrink-0">
          <div className="flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {QUICK_COMMANDS.map(cmd => (
              <button key={cmd} onClick={() => sendMessage(cmd)} disabled={loading}
                className="text-[10px] px-2.5 py-1 rounded-full whitespace-nowrap shrink-0 transition-all disabled:opacity-30"
                style={{ border: '1px solid rgba(124,108,247,0.25)', color: 'rgba(124,108,247,0.8)', background: 'rgba(124,108,247,0.06)' }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(124,108,247,0.15)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'rgba(124,108,247,0.06)')}>
                {cmd}
              </button>
            ))}
          </div>
        </div>

        {/* Voice indicator */}
        {listening && (
          <div className="mx-3 mb-2 px-3 py-2 rounded-xl border shrink-0"
            style={{ background: 'rgba(124,108,247,0.08)', borderColor: 'rgba(124,108,247,0.25)' }}>
            <Waveform />
            <div className="text-[10px] text-center text-white/40 mt-1">Listening — speak now…</div>
          </div>
        )}

        {/* Input row */}
        <div className="px-3 pb-3 shrink-0 border-t border-white/[0.06] pt-2">
          <div className="flex gap-2">
            <button onClick={toggleListen} disabled={loading}
              className={cn(
                'p-2 rounded-lg border transition-all shrink-0 disabled:opacity-40',
                listening
                  ? 'bg-red-500/20 border-red-500/30 text-red-400'
                  : 'border-white/10 text-white/30 hover:text-white hover:border-white/25'
              )}>
              {listening ? <MicOff size={14} /> : <Mic size={14} />}
            </button>
            <input ref={inputRef} value={input} onChange={e => setInput(e.target.value)} disabled={loading}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input) } }}
              placeholder="Ask anything…"
              className="input flex-1 text-xs py-2 min-w-0"
            />
            <button onClick={() => sendMessage(input)} disabled={!input.trim() || loading}
              className="p-2 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-all shrink-0 hover:brightness-110 active:scale-95"
              style={{ background: 'linear-gradient(135deg,#7c6cf7,#4ecdc4)' }}>
              {loading
                ? <Loader2 size={14} className="text-white animate-spin" />
                : <Send size={14} className="text-white" />
              }
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

// ─── Settings wrapper ─────────────────────────────────────
export function AIAssistantWithSettings() {
  const [apiKey, setApiKey] = useState(() => {
    try { return localStorage.getItem('crm_ai_key') ?? '' } catch { return '' }
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [keyInput, setKeyInput] = useState('')

  const openSettings = () => { setKeyInput(apiKey); setSettingsOpen(true) }

  const saveKey = () => {
    const k = keyInput.trim()
    setApiKey(k)
    try { localStorage.setItem('crm_ai_key', k) } catch {}
    setSettingsOpen(false)
  }

  return (
    <>
      <AIAssistant apiKey={apiKey} />

      {/* Settings gear */}
      <button onClick={openSettings} title="Configure AI API Key"
        className="fixed bottom-6 right-20 z-50 w-8 h-8 rounded-full flex items-center justify-center transition-all hover:scale-110 border border-white/10 hover:border-white/25"
        style={{ backgroundColor: 'var(--card-bg)' }}>
        <Settings size={13} className="text-white/35 hover:text-white transition-colors" />
      </button>

      {/* API Key panel */}
      {settingsOpen && (
        <div className="fixed bottom-16 right-20 z-50 rounded-xl shadow-2xl p-4 w-72"
          style={{ backgroundColor: 'var(--card-bg)', border: '1px solid var(--border-soft)' }}>
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm font-semibold text-white">Anthropic API Key</div>
            <button onClick={() => setSettingsOpen(false)} className="text-white/30 hover:text-white transition-colors"><X size={14} /></button>
          </div>
          <p className="text-xs text-white/40 mb-3 leading-relaxed">
            Your key is stored locally in the browser. Without a key, demo responses are used.
          </p>
          <input type="password" className="input text-xs py-2 mb-2 font-mono" placeholder="sk-ant-api03-…"
            value={keyInput} onChange={e => setKeyInput(e.target.value)} autoFocus />
          <div className="flex gap-2">
            <button onClick={() => { setKeyInput(''); setApiKey(''); try { localStorage.removeItem('crm_ai_key') } catch {} setSettingsOpen(false) }}
              className="flex-1 text-xs py-1.5 text-center rounded-lg border border-white/10 text-white/40 hover:text-white transition-colors">
              Clear Key
            </button>
            <button onClick={saveKey} className="flex-1 text-xs py-1.5 text-center rounded-lg bg-brand-500 hover:bg-brand-600 text-white transition-colors font-medium">
              Save Key
            </button>
          </div>
        </div>
      )}
    </>
  )
}
