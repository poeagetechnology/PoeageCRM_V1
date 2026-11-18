import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Plus, FileText, Send, CheckCircle, Clock, AlertCircle,
  Printer, Trash2, Eye, X, Download,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui'
import { useToast } from '@/hooks/useToast'
import { clientsService, invoicesService } from '@/services/firestoreService'
import type { Client, Invoice, InvoiceLineItem, InvoiceStatus } from '@/types'
import { downloadElementAsPdf } from '@/utils/downloadPdf'

const STATUS_META: Record<InvoiceStatus, { cls: string; icon: React.ReactNode; label: string }> = {
  draft:   { cls: 'bg-white/10 text-white/50',        icon: <FileText size={11} />,    label: 'Draft' },
  sent:    { cls: 'bg-blue-500/20 text-blue-400',      icon: <Send size={11} />,        label: 'Sent' },
  paid:    { cls: 'bg-green-500/20 text-green-400',    icon: <CheckCircle size={11} />, label: 'Paid' },
  overdue: { cls: 'bg-red-500/20 text-red-400',        icon: <AlertCircle size={11} />, label: 'Overdue' },
}

function calcTotals(inv: Invoice) {
  const subtotal = inv.lineItems.reduce((s, l) =>
    s + (Number.isFinite(l.quantity) ? l.quantity : 0) * (Number.isFinite(l.rate) ? l.rate : 0), 0)
  const taxPct = Number.isFinite(inv.taxPct) ? inv.taxPct : 0
  const discountPct = Number.isFinite(inv.discountPct) ? inv.discountPct : 0
  const discount = subtotal * (discountPct / 100)
  const afterDiscount = subtotal - discount
  const tax   = afterDiscount * (taxPct / 100)
  const total = afterDiscount + tax
  return { subtotal, discount, tax, total }
}

const fmt = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

// ─── Printable Invoice ────────────────────────────────────
function PrintableInvoice({ inv }: { inv: Invoice }) {
  const { subtotal, discount, tax, total } = calcTotals(inv)
  return (
    <div style={{ fontFamily: 'Arial,sans-serif', padding: '40px 48px', maxWidth: 760, margin: '0 auto', color: '#111' }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg,#1e3a8a,#3b82f6)', borderRadius: 12, padding: '24px 32px', color: '#fff', marginBottom: 32 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: -0.5 }}>PoeageCRM</div>
            <div style={{ fontSize: 11, opacity: 0.8, marginTop: 4 }}>123 Tech Park, Bengaluru 560001</div>
            <div style={{ fontSize: 11, opacity: 0.8 }}>billing@poeagecrm.com · +91 98765 00000</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 26, fontWeight: 700 }}>INVOICE</div>
            <div style={{ fontSize: 14, opacity: 0.9, marginTop: 4 }}>{inv.invoiceNumber}</div>
          </div>
        </div>
      </div>

      {/* Bill to / Dates */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginBottom: 32 }}>
        <div>
          <div style={{ fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>Bill To</div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{inv.client}</div>
          <div style={{ fontSize: 12, color: '#4b5563', marginTop: 4, lineHeight: 1.5 }}>{inv.clientAddress}</div>
          <div style={{ fontSize: 12, color: '#4b5563' }}>{inv.clientEmail}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          {[['Issue Date', inv.issueDate], ['Due Date', inv.dueDate]].map(([l, v]) => (
            <div key={l} style={{ marginBottom: 8 }}>
              <span style={{ fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1 }}>{l}: </span>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{v}</span>
            </div>
          ))}
          <div style={{ display: 'inline-block', background: '#dcfce7', color: '#166534', borderRadius: 6, padding: '4px 12px', fontSize: 11, fontWeight: 700, marginTop: 4 }}>
            {STATUS_META[inv.status].label}
          </div>
        </div>
      </div>

      {/* Line items */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 24 }}>
        <thead>
          <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
            {['Description', 'Qty', 'Rate', 'Amount'].map((h, i) => (
              <th key={h} style={{ textAlign: i === 0 ? 'left' : 'right', padding: '10px 14px', fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.5 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {inv.lineItems.map(item => (
            <tr key={item.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
              <td style={{ padding: '12px 14px', fontSize: 13 }}>{item.description}</td>
              <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13 }}>{item.quantity}</td>
              <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13 }}>{fmt(item.rate)}</td>
              <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700 }}>{fmt(item.quantity * item.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 32 }}>
        <div style={{ width: 280 }}>
          {[
            ['Subtotal', fmt(subtotal)],
            ...(discount > 0 ? [[`Discount (${inv.discountPct}%)`, `−${fmt(discount)}`]] : []),
            [`GST (${inv.taxPct}%)`, fmt(tax)],
          ].map(([l, v]) => (
            <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', fontSize: 13, color: '#6b7280', borderBottom: '1px solid #f1f5f9' }}>
              <span>{l}</span><span>{v}</span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '14px 0 0', fontSize: 19, fontWeight: 800, color: '#1e3a8a', borderTop: '2px solid #e2e8f0', marginTop: 6 }}>
            <span>Grand Total</span><span>{fmt(total)}</span>
          </div>
        </div>
      </div>

      {inv.notes && (
        <div style={{ padding: '14px 18px', background: '#f0f6ff', borderRadius: 8, borderLeft: '4px solid #3b82f6', marginBottom: 24 }}>
          <div style={{ fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>Notes</div>
          <div style={{ fontSize: 13, color: '#374151' }}>{inv.notes}</div>
        </div>
      )}

      <div style={{ paddingTop: 20, borderTop: '1px solid #e2e8f0', textAlign: 'center', fontSize: 11, color: '#9ca3af' }}>
        Payment Terms: Net 14 days · Bank: HDFC Bank · Account: 1234 5678 90 · IFSC: HDFC0001234
      </div>
    </div>
  )
}

// ─── Invoice Builder ──────────────────────────────────────
interface BuilderProps {
  open: boolean
  initial: Invoice | null
  clients: Client[]
  saving: boolean
  onClose: () => void
  onSave: (inv: Invoice) => Promise<void>
}

function makeBlank(): Invoice {
  return {
    id: '',
    invoiceNumber: `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`,
    clientId: '', client: '', clientEmail: '', clientAddress: '',
    status: 'draft',
    issueDate: new Date().toISOString().split('T')[0],
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
    lineItems: [{ id: '1', description: '', quantity: 1, rate: 0 }],
    taxPct: 18, discountPct: 0, notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function InvoiceBuilder({ open, initial, clients, saving, onClose, onSave }: BuilderProps) {
  const [inv, setInv] = useState<Invoice>(() => initial ?? makeBlank())

  // Re-sync when the prop changes (edit vs. new)
  useEffect(() => {
    setInv(initial ?? makeBlank())
  }, [initial, open])

  const set = <K extends keyof Invoice>(k: K, v: Invoice[K]) => setInv(p => ({ ...p, [k]: v }))

  const setLine = (id: string, k: keyof InvoiceLineItem, v: string | number) =>
    setInv(p => ({ ...p, lineItems: p.lineItems.map(l => l.id === id ? { ...l, [k]: v } : l) }))

  const addLine  = () => setInv(p => ({ ...p, lineItems: [...p.lineItems, { id: Date.now().toString(), description: '', quantity: 1, rate: 0 }] }))
  const dropLine = (id: string) => setInv(p => ({ ...p, lineItems: p.lineItems.filter(l => l.id !== id) }))

  const { subtotal, discount, tax, total } = calcTotals(inv)

  if (!open) return null

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit Invoice' : 'New Invoice'} size="xl">
      <div className="flex flex-col gap-4 max-h-[75vh] overflow-y-auto pr-1">
        {/* Client details */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label className="label">Invoice Number</label>
            <input className="input font-mono" value={inv.invoiceNumber} onChange={e => set('invoiceNumber', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Client *</label>
            <select className="input" value={inv.clientId} onChange={e => {
              const client = clients.find(c => c.id === e.target.value)
              setInv(p => ({
                ...p,
                clientId: client?.id || '',
                client: client?.company || client?.name || '',
                clientEmail: client?.email || '',
                clientAddress: client?.address || '',
              }))
            }}>
              <option value="">Select client…</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.company || c.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Client Email</label>
            <input type="email" className="input" placeholder="client@company.com" value={inv.clientEmail} onChange={e => set('clientEmail', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Client Address</label>
            <input className="input" placeholder="Address" value={inv.clientAddress} onChange={e => set('clientAddress', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Issue Date</label>
            <input type="date" className="input" value={inv.issueDate} onChange={e => set('issueDate', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Due Date</label>
            <input type="date" className="input" value={inv.dueDate} onChange={e => set('dueDate', e.target.value)} />
          </div>
        </div>

        {/* Line items */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="label mb-0">Line Items</span>
            <button onClick={addLine} className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1 transition-colors">
              <Plus size={12} /> Add row
            </button>
          </div>
          <div className="rounded-xl overflow-hidden border border-white/5">
            <div className="grid text-[10px] text-white/30 uppercase tracking-wider px-3 py-2 bg-white/[0.02]"
              style={{ gridTemplateColumns: '1fr 56px 100px 80px 28px' }}>
              <span>Description</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Rate (₹)</span>
              <span className="text-right">Amount</span>
              <span />
            </div>
            {inv.lineItems.map(line => (
              <div key={line.id} className="grid gap-2 items-center px-3 py-2 border-t border-white/5"
                style={{ gridTemplateColumns: '1fr 56px 100px 80px 28px' }}>
                <input className="input text-xs py-1.5" placeholder="Description" value={line.description}
                  onChange={e => setLine(line.id, 'description', e.target.value)} />
                <input type="number" className="input text-xs py-1.5 text-right" min={1} value={line.quantity}
                  onChange={e => setLine(line.id, 'quantity', Math.max(1, Number(e.target.value)))} />
                <input type="number" className="input text-xs py-1.5 text-right" min={0} value={line.rate}
                  onChange={e => setLine(line.id, 'rate', Math.max(0, Number(e.target.value)))} />
                <div className="text-xs text-white/70 text-right font-semibold">{fmt(line.quantity * line.rate)}</div>
                <button onClick={() => dropLine(line.id)} disabled={inv.lineItems.length === 1}
                  className="p-1 hover:bg-red-500/10 rounded text-white/20 hover:text-red-400 transition-colors disabled:opacity-20 disabled:cursor-not-allowed">
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Tax, discount, totals */}
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label className="label">GST (%)</label>
                <input type="number" className="input" min={0} max={100} value={inv.taxPct}
                  onChange={e => set('taxPct', Math.min(100, Math.max(0, Number(e.target.value))))} />
              </div>
              <div className="flex flex-col gap-1">
                <label className="label">Discount (%)</label>
                <input type="number" className="input" min={0} max={100} value={inv.discountPct}
                  onChange={e => set('discountPct', Math.min(100, Math.max(0, Number(e.target.value))))} />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Notes</label>
              <textarea className="input resize-none text-sm" rows={3} value={inv.notes}
                onChange={e => set('notes', e.target.value)} placeholder="Payment terms, special instructions…" />
            </div>
          </div>

          {/* Totals card */}
          <div className="card p-4 flex flex-col gap-2 justify-center">
            {[
              { label: 'Subtotal', value: fmt(subtotal) },
              ...(discount > 0 ? [{ label: `Discount (${inv.discountPct}%)`, value: `−${fmt(discount)}` }] : []),
              { label: `GST (${inv.taxPct}%)`, value: fmt(tax) },
            ].map(r => (
              <div key={r.label} className="flex justify-between text-sm text-white/50 pb-2 border-b border-white/5">
                <span>{r.label}</span><span>{r.value}</span>
              </div>
            ))}
            <div className="flex justify-between text-base font-bold text-white pt-1">
              <span>Grand Total</span><span className="text-brand-400">{fmt(total)}</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          <button onClick={() => void onSave(inv)} disabled={saving || !inv.clientId || !inv.lineItems.some(line => line.description.trim())} className="btn-primary disabled:opacity-40">
            {saving ? 'Saving…' : 'Save Invoice'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ─── Main Page ────────────────────────────────────────────
export function BillingPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [builderOpen, setBuilderOpen] = useState(false)
  const [editingInv, setEditingInv] = useState<Invoice | null>(null)
  const [printInv, setPrintInv] = useState<Invoice | null>(null)
  const [filterStatus, setFilterStatus] = useState<InvoiceStatus | ''>('')
  const [filterClient, setFilterClient] = useState('')
  const { success, info, error } = useToast()
  const errorToast = useRef(error)
  errorToast.current = error

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [invoiceRows, clientRows] = await Promise.all([
        invoicesService.getAll(),
        clientsService.getAll(),
      ])
      setInvoices(invoiceRows)
      setClients(clientRows)
    } catch (e) {
      errorToast.current('Unable to load billing data', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const getEffectiveStatus = (invoice: Invoice): InvoiceStatus =>
    invoice.status === 'sent' && invoice.dueDate < new Date().toISOString().slice(0, 10)
      ? 'overdue'
      : invoice.status

  const filtered = invoices.filter(i => {
    if (filterStatus && getEffectiveStatus(i) !== filterStatus) return false
    if (filterClient && !i.client.toLowerCase().includes(filterClient.toLowerCase())) return false
    return true
  })

  const stats = {
    total:       invoices.reduce((s, i) => s + calcTotals(i).total, 0),
    paid:        invoices.filter(i => i.status === 'paid').reduce((s, i) => s + calcTotals(i).total, 0),
    outstanding: invoices.filter(i => i.status !== 'paid').reduce((s, i) => s + calcTotals(i).total, 0),
    overdue:     invoices.filter(i => getEffectiveStatus(i) === 'overdue').length,
  }

  const saveInvoice = async (inv: Invoice) => {
    const invoiceNumber = inv.invoiceNumber.trim()
    const duplicate = invoices.some((row) =>
      row.id !== inv.id && row.invoiceNumber.trim().toLowerCase() === invoiceNumber.toLowerCase(),
    )
    if (!invoiceNumber) {
      error('Invoice number required', 'Enter a unique invoice number.')
      return
    }
    if (duplicate) {
      error('Duplicate invoice number', 'Use a unique invoice number.')
      return
    }
    if (!inv.clientId) {
      error('Client required', 'Select a client for this invoice.')
      return
    }
    if (!inv.lineItems.some((line) => line.description.trim() && line.quantity > 0 && line.rate >= 0)) {
      error('Invalid line item', 'Add a description, quantity, and valid rate.')
      return
    }
    if (inv.dueDate && inv.issueDate && inv.dueDate < inv.issueDate) {
      error('Invalid due date', 'The due date cannot be before the issue date.')
      return
    }
    setSaving(true)
    try {
      const { id } = inv
      const data = {
        invoiceNumber: inv.invoiceNumber.trim(),
        clientId: inv.clientId,
        client: inv.client,
        clientEmail: inv.clientEmail,
        clientAddress: inv.clientAddress,
        status: inv.status,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        lineItems: inv.lineItems.map((line) => ({
          ...line,
          description: line.description.trim(),
          quantity: Number.isFinite(line.quantity) ? Math.max(1, line.quantity) : 1,
          rate: Number.isFinite(line.rate) ? Math.max(0, line.rate) : 0,
        })),
        taxPct: inv.taxPct,
        discountPct: inv.discountPct,
        notes: inv.notes,
      }
      if (id) await invoicesService.update(id, data)
      else await invoicesService.create(data)
      setBuilderOpen(false)
      setEditingInv(null)
      await load()
      success('Invoice saved', inv.invoiceNumber)
    } catch (e) {
      error('Unable to save invoice', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const updateStatus = async (id: string, status: InvoiceStatus) => {
    try {
      await invoicesService.update(id, { status })
      await load()
      info('Status updated', `Invoice marked as ${status}`)
    } catch (e) {
      error('Unable to update invoice', e instanceof Error ? e.message : 'Please try again.')
    }
  }

  const deleteInvoice = async (id: string) => {
    if (!window.confirm('Delete this invoice? This action cannot be undone.')) return
    try {
      await invoicesService.delete(id)
      await load()
      success('Invoice deleted')
    } catch (e) {
      error('Unable to delete invoice', e instanceof Error ? e.message : 'Please try again.')
    }
  }

  const handlePrint = (inv: Invoice) => {
    setPrintInv({ ...inv, status: getEffectiveStatus(inv) })
    setTimeout(() => window.print(), 200)
  }

  const handleDownload = async (inv: Invoice) => {
    setPrintInv({ ...inv, status: getEffectiveStatus(inv) })
    await new Promise(resolve => window.requestAnimationFrame(() => resolve(undefined)))
    await new Promise(resolve => window.requestAnimationFrame(() => resolve(undefined)))
    try {
      await downloadElementAsPdf(
        'invoice-download',
        `${inv.invoiceNumber.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}.pdf`,
        'portrait',
      )
      success('Invoice downloaded', inv.invoiceNumber)
    } catch (e) {
      error('Unable to download invoice', e instanceof Error ? e.message : 'Please try again.')
    }
  }

  return (
    <div className="flex flex-col gap-6 animate-in">
      {/* Print CSS */}
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .print-only { display: block !important; }
          @page { margin: 15mm; }
        }
        .print-only { display: none; }
      `}</style>

      {/* Printable invoice — hidden on screen, shown when printing */}
      <div id="invoice-download" className="print-only fixed left-[-10000px] top-0 w-[760px] bg-white z-[9999]">
        {printInv && <PrintableInvoice inv={printInv} />}
      </div>

      {/* ── Page header ─────────────────────────────── */}
      <div className="page-header no-print">
        <div>
          <h1 className="page-title">Billing & Invoices</h1>
          <p className="text-white/40 text-sm mt-0.5">{invoices.length} invoices</p>
        </div>
        <button onClick={() => { setEditingInv(null); setBuilderOpen(true) }} className="btn-primary flex items-center gap-2 text-sm">
          <Plus size={15} /> New Invoice
        </button>
      </div>

      {/* ── Stats ────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        {[
          { label: 'Total Billed',  value: fmt(stats.total),        icon: <FileText size={18} />,    cls: 'text-brand-400' },
          { label: 'Total Paid',    value: fmt(stats.paid),         icon: <CheckCircle size={18} />, cls: 'text-green-400' },
          { label: 'Outstanding',   value: fmt(stats.outstanding),  icon: <Clock size={18} />,       cls: 'text-yellow-400' },
          { label: 'Overdue',       value: `${stats.overdue} inv`,  icon: <AlertCircle size={18} />, cls: 'text-red-400' },
        ].map(s => (
          <div key={s.label} className="stat-card">
            <div className={cn('p-2 rounded-lg bg-white/5 w-fit', s.cls)}>{s.icon}</div>
            <div>
              <div className="text-2xl font-display font-bold text-theme">{s.value}</div>
              <div className="text-xs text-theme-soft mt-0.5">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* ── Filters ──────────────────────────────────── */}
      <div className="flex items-center gap-3 flex-wrap no-print">
        <input className="input w-44 text-sm" placeholder="Search client…" value={filterClient}
          onChange={e => setFilterClient(e.target.value)} />
        <div className="flex items-center gap-1 bg-surface-800 border border-white/10 rounded-lg p-1">
          {(['', 'draft', 'sent', 'paid', 'overdue'] as const).map(s => (
            <button key={s} onClick={() => setFilterStatus(s as InvoiceStatus | '')}
              className={cn('px-3 py-1 rounded text-xs font-medium transition-all capitalize',
                filterStatus === s ? 'bg-brand-500 text-white' : 'text-white/40 hover:text-white'
              )}>{s || 'All'}</button>
          ))}
        </div>
      </div>

      {/* ── Invoice table ─────────────────────────────── */}
      <div className="card overflow-hidden no-print">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/5">
              {['Invoice #', 'Client', 'Issue Date', 'Due Date', 'Amount', 'Status', 'Actions'].map(h => (
                <th key={h} className="th">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="td text-center py-16 text-white/40">Loading invoices…</td></tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="td text-center py-16">
                  <div className="flex flex-col items-center gap-2 text-white/20">
                    <FileText size={28} />
                    <span className="text-sm">No invoices found</span>
                  </div>
                </td>
              </tr>
            ) : filtered.map(inv => {
              const { total } = calcTotals(inv)
              const status = getEffectiveStatus(inv)
              const sm = STATUS_META[status]
              return (
                <tr key={inv.id} className="table-row">
                  <td className="td">
                    <span className="font-mono text-sm text-white/80 font-medium">{inv.invoiceNumber}</span>
                  </td>
                  <td className="td text-white/60">{inv.client}</td>
                  <td className="td text-white/45 text-xs">{inv.issueDate}</td>
                  <td className="td text-white/45 text-xs">{inv.dueDate}</td>
                  <td className="td font-semibold text-white/80">{fmt(total)}</td>
                  <td className="td">
                    <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium', sm.cls)}>
                      {sm.icon} {sm.label}
                    </span>
                  </td>
                  <td className="td">
                    <div className="flex items-center gap-0.5">
                      <button onClick={() => void handleDownload(inv)} title="Download PDF"
                        className="p-1.5 hover:bg-green-500/10 rounded text-white/25 hover:text-green-400 transition-colors">
                        <Download size={13} />
                      </button>
                      <button onClick={() => handlePrint(inv)} title="Print / Download"
                        className="p-1.5 hover:bg-white/10 rounded text-white/25 hover:text-white transition-colors">
                        <Printer size={13} />
                      </button>
                      <button onClick={() => { setEditingInv(inv); setBuilderOpen(true) }} title="Edit"
                        className="p-1.5 hover:bg-white/10 rounded text-white/25 hover:text-white transition-colors">
                        <Eye size={13} />
                      </button>
                      {status === 'draft' && (
                        <button onClick={() => void updateStatus(inv.id, 'sent')} title="Mark Sent"
                          className="p-1.5 hover:bg-blue-500/10 rounded text-white/25 hover:text-blue-400 transition-colors">
                          <Send size={13} />
                        </button>
                      )}
                      {(status === 'sent' || status === 'overdue') && (
                        <button onClick={() => void updateStatus(inv.id, 'paid')} title="Mark Paid"
                          className="p-1.5 hover:bg-green-500/10 rounded text-white/25 hover:text-green-400 transition-colors">
                          <CheckCircle size={13} />
                        </button>
                      )}
                      <button onClick={() => void deleteInvoice(inv.id)} title="Delete"
                        className="p-1.5 hover:bg-red-500/10 rounded text-white/25 hover:text-red-400 transition-colors">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <InvoiceBuilder
        open={builderOpen}
        initial={editingInv}
        clients={clients}
        saving={saving}
        onClose={() => { setBuilderOpen(false); setEditingInv(null) }}
        onSave={saveInvoice}
      />
    </div>
  )
}
