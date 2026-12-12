import { useEffect, useState } from 'react'
import { Plus, Award, Printer, Search, X, Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui'
import { useToast } from '@/hooks/useToast'
import { certificationsService } from '@/services/firestoreService'
import type { Certification } from '@/types'
import { downloadElementAsPdf } from '@/utils/downloadPdf'
import { PrintPortal, afterRender, printAfterRender } from '@/components/PrintPortal'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useWorkspaceName } from '@/hooks/useWorkspaceName'
import { access } from '@/lib/access'

// ─── Types ───────────────────────────────────────────────
const GRADE_COLORS: Record<string, string> = {
  'A+': 'text-green-400 bg-green-500/15',
  'A':  'text-emerald-400 bg-emerald-500/12',
  'B+': 'text-blue-400 bg-blue-500/15',
  'B':  'text-sky-400 bg-sky-500/12',
  'C':  'text-yellow-400 bg-yellow-500/15',
}

// ─── Certificate Layout (print) ───────────────────────────
function CertificateLayout({ cert, company }: { cert: Certification; company: string }) {
  const dateStr = new Date(cert.completionDate + 'T00:00:00').toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  })

  return (
    <div style={{
      width: '100%', maxWidth: 840, margin: '0 auto', padding: '56px 72px', position: 'relative',
      fontFamily: 'Georgia, "Times New Roman", serif', color: '#1a1a2e', boxSizing: 'border-box',
      background: '#fffdf5',
    }}>
      {/* Outer decorative border */}
      <div style={{ position: 'absolute', inset: 16, border: '3px solid #1e3a8a', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', inset: 22, border: '1px solid #b8860b', pointerEvents: 'none' }} />

      {/* Corner stars */}
      {[
        { top: 10, left: 10 }, { top: 10, right: 10 },
        { bottom: 10, left: 10 }, { bottom: 10, right: 10 },
      ].map((pos, i) => (
        <svg key={i} width="30" height="30" viewBox="0 0 30 30" style={{ position: 'absolute', ...pos }} fill="#1e3a8a">
          <polygon points="15,2 17.9,10.4 27,10.4 19.6,16 22.5,24.4 15,18.8 7.5,24.4 10.4,16 3,10.4 12.1,10.4" />
        </svg>
      ))}

      {/* Logo area */}
      <div style={{ textAlign: 'center', marginBottom: 28 }}>
        <div style={{
          width: 68, height: 68, borderRadius: '50%', background: 'linear-gradient(135deg,#1e3a8a,#3b82f6)',
          margin: '0 auto 10px', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <svg viewBox="0 0 24 24" fill="white" width="34" height="34"><path d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
        </div>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase', color: '#1e3a8a', fontFamily: 'Arial, sans-serif' }}>
          {company}
        </div>
        <div style={{ width: 60, height: 2, background: '#b8860b', margin: '8px auto 0' }} />
      </div>

      {/* Title */}
      <div style={{ textAlign: 'center', marginBottom: 24 }}>
        <div style={{ fontSize: 11, color: '#6b7280', letterSpacing: 4, textTransform: 'uppercase', marginBottom: 10, fontFamily: 'Arial,sans-serif' }}>
          Certificate of Completion
        </div>
        <div style={{ fontSize: 12, color: '#9ca3af', letterSpacing: 3, textTransform: 'uppercase', fontFamily: 'Arial,sans-serif' }}>
          This is to proudly certify that
        </div>
      </div>

      {/* Recipient name */}
      <div style={{ textAlign: 'center', marginBottom: 20 }}>
        <div style={{ fontSize: 42, fontWeight: 700, color: '#1e3a8a', letterSpacing: -1 }}>{cert.internName}</div>
        <div style={{ width: 220, height: 2, background: 'linear-gradient(to right, transparent, #b8860b, transparent)', margin: '10px auto 0' }} />
      </div>

      {/* Course */}
      <div style={{ textAlign: 'center', marginBottom: 28 }}>
        <div style={{ fontSize: 11, color: '#6b7280', letterSpacing: 3, textTransform: 'uppercase', marginBottom: 8, fontFamily: 'Arial,sans-serif' }}>
          has successfully completed
        </div>
        <div style={{ fontSize: 24, fontWeight: 600, color: '#111827', fontStyle: 'italic' }}>
          {cert.courseName}
        </div>
      </div>

      {/* Grade badge */}
      <div style={{ textAlign: 'center', marginBottom: 36 }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 8,
          padding: '8px 24px', background: '#fef9c3', color: '#78350f',
          border: '2px solid #b8860b', borderRadius: 999, fontWeight: 700,
          fontSize: 15, fontFamily: 'Arial, sans-serif',
        }}>
          ★ Grade: {cert.grade} &nbsp;·&nbsp; Score: {cert.score}% ★
        </span>
      </div>

      {/* Details row */}
      <div style={{ display: 'flex', justifyContent: 'space-around', marginBottom: 44, padding: '16px 0', borderTop: '1px solid #e5e7eb', borderBottom: '1px solid #e5e7eb' }}>
        {[
          { label: 'Completion Date', value: dateStr },
          { label: 'Certificate ID',  value: cert.certId },
          { label: 'Instructor',      value: cert.instructorName },
        ].map(item => (
          <div key={item.label} style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 9, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 1.5, fontFamily: 'Arial,sans-serif', marginBottom: 4 }}>{item.label}</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#111827', fontFamily: 'Arial,sans-serif' }}>{item.value}</div>
          </div>
        ))}
      </div>

      {/* Signatures + seal */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div style={{ textAlign: 'center', minWidth: 140 }}>
          <div style={{ borderTop: '1.5px solid #374151', paddingTop: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{cert.instructorName}</div>
            <div style={{ fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1, fontFamily: 'Arial,sans-serif', marginTop: 2 }}>Instructor</div>
          </div>
        </div>

        {/* Official seal */}
        <div style={{
          width: 84, height: 84, borderRadius: '50%',
          border: '3px solid #1e3a8a', background: 'radial-gradient(circle,#f0f4ff,#dbeafe)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          boxShadow: 'inset 0 0 8px rgba(30,58,138,0.2)',
        }}>
          <svg viewBox="0 0 30 30" fill="#1e3a8a" width="26" height="26">
            <polygon points="15,2 17.9,10.4 27,10.4 19.6,16 22.5,24.4 15,18.8 7.5,24.4 10.4,16 3,10.4 12.1,10.4" />
          </svg>
          <div style={{ fontSize: 5.5, color: '#1e3a8a', textTransform: 'uppercase', letterSpacing: 0.5, fontFamily: 'Arial,sans-serif', textAlign: 'center', marginTop: 2 }}>
            Official<br/>Seal
          </div>
        </div>

        <div style={{ textAlign: 'center', minWidth: 140 }}>
          <div style={{ borderTop: '1.5px solid #374151', paddingTop: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Vignesh K</div>
            <div style={{ fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1, fontFamily: 'Arial,sans-serif', marginTop: 2 }}>Director, {company}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────
export function CertificationsPage() {
  const [certs, setCerts] = useState<Certification[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [printCert, setPrintCert] = useState<Certification | null>(null)
  const [search, setSearch] = useState('')
  const [filterCourse, setFilterCourse] = useState('')
  const [filterGrade, setFilterGrade] = useState('')
  const { success, error: showError } = useToast()
  const company = useWorkspaceName()
  const isSales = access.isSales(useAuthStore(s => s.user?.role))

  const loadCertificates = async () => {
    if (isSales) { setLoading(false); return }
    try {
      setCerts(await certificationsService.getAll())
    } catch (e) {
      showError('Unable to load certificates', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadCertificates()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [form, setForm] = useState({
    internName: '', courseName: '', completionDate: '',
    grade: 'A', score: 90, instructorName: '',
  })

  const courses = [...new Set(certs.map(c => c.courseName))]

  const filtered = certs.filter(c => {
    if (search && !(c.internName || '').toLowerCase().includes(search.toLowerCase())) return false
    if (filterCourse && c.courseName !== filterCourse) return false
    if (filterGrade && c.grade !== filterGrade) return false
    return true
  })

  // One past the highest number issued, so a deleted certificate's ID is never reused.
  const nextCertId = () => {
    const year = new Date().getFullYear()
    const highest = certs.reduce((max, c) => {
      const match = new RegExp(`^CERT-${year}-(\\d+)$`).exec(c.certId || '')
      return match ? Math.max(max, Number(match[1])) : max
    }, 0)
    return `CERT-${year}-${String(highest + 1).padStart(3, '0')}`
  }

  const addCert = async () => {
    if (!form.internName || !form.courseName || !form.completionDate || !form.instructorName) return
    const newCert = {
      certId: nextCertId(),
      internName: form.internName,
      courseName: form.courseName,
      completionDate: form.completionDate,
      grade: form.grade,
      score: form.score,
      instructorName: form.instructorName,
    }
    try {
      setSaving(true)
      await certificationsService.create(newCert)
      await loadCertificates()
      setModalOpen(false)
      setForm({ internName: '', courseName: '', completionDate: '', grade: 'A', score: 90, instructorName: '' })
      success('Certificate issued', `${newCert.certId} — ${newCert.internName}`)
    } catch (e) {
      showError('Unable to issue certificate', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const deleteCertificate = async (cert: Certification) => {
    if (!window.confirm(`Delete certificate ${cert.certId}?`)) return
    try {
      await certificationsService.delete(cert.id)
      await loadCertificates()
      success('Certificate deleted', cert.certId)
    } catch (e) {
      showError('Unable to delete certificate', e instanceof Error ? e.message : 'Please try again.')
    }
  }

  const handlePrint = (cert: Certification) => {
    setPrintCert(cert)
    printAfterRender()
  }

  const handleDownload = async (cert: Certification) => {
    setPrintCert(cert)
    await afterRender()
    try {
      await downloadElementAsPdf(
        'certificate-download',
        `${cert.certId}-${cert.internName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}.pdf`,
        'landscape',
      )
      success('Certificate downloaded', cert.certId)
    } catch (e) {
      showError('Unable to download certificate', e instanceof Error ? e.message : 'Please try again.')
    }
  }

  if (isSales) return <p className="text-center text-sm text-white/40 py-20">Certifications are not available for your role.</p>

  return (
    <div className="flex flex-col gap-6 animate-in">
      {printCert && (
        <PrintPortal id="certificate-download" width={840} landscape>
          <CertificateLayout cert={printCert} company={company} />
        </PrintPortal>
      )}

      {/* ── Header ──────────────────────────────────── */}
      <div className="page-header no-print">
        <div>
          <h1 className="page-title">Certifications</h1>
          <p className="text-white/40 text-sm mt-0.5">{certs.length} certificates issued</p>
        </div>
        <button onClick={() => setModalOpen(true)} className="btn-primary flex items-center gap-2 text-sm">
          <Plus size={15} /> Issue Certificate
        </button>
      </div>

      {/* ── Stats ────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        {[
          { label: 'Total Issued',   value: certs.length,                                                                  color: 'text-brand-400' },
          { label: 'A+ Grades',      value: certs.filter(c => c.grade === 'A+').length,                                    color: 'text-yellow-400' },
          { label: 'Avg Score',      value: `${Math.round(certs.reduce((s, c) => s + c.score, 0) / certs.length || 0)}%`, color: 'text-green-400' },
          { label: 'Courses',        value: courses.length,                                                                color: 'text-purple-400' },
        ].map(s => (
          <div key={s.label} className="stat-card">
            <div className={cn('p-2 bg-white/5 rounded-lg w-fit', s.color)}>
              <Award size={20} />
            </div>
            <div>
              <div className="text-2xl font-display font-bold text-theme">{s.value}</div>
              <div className="text-xs text-theme-soft">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* ── Filters ──────────────────────────────────── */}
      <div className="flex items-center gap-3 flex-wrap no-print">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30 pointer-events-none" />
          <input className="input pl-8 w-48 text-sm" placeholder="Search intern name…" value={search}
            onChange={e => setSearch(e.target.value)} />
        </div>
        <select className="input w-52 text-sm" value={filterCourse} onChange={e => setFilterCourse(e.target.value)}>
          <option value="">All Courses</option>
          {courses.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="input w-28 text-sm" value={filterGrade} onChange={e => setFilterGrade(e.target.value)}>
          <option value="">All Grades</option>
          {['A+', 'A', 'B+', 'B', 'C'].map(g => <option key={g} value={g}>{g}</option>)}
        </select>
        {(search || filterCourse || filterGrade) && (
          <button onClick={() => { setSearch(''); setFilterCourse(''); setFilterGrade('') }}
            className="text-xs text-white/40 hover:text-white flex items-center gap-1 transition-colors">
            <X size={12} /> Clear filters
          </button>
        )}
      </div>

      {/* ── Table ─────────────────────────────────────── */}
      <div className="card overflow-x-auto no-print">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/5">
              {['Cert ID', 'Intern', 'Course', 'Date', 'Grade', 'Score', 'Instructor', ''].map(h => (
                <th key={h} className="th">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="td text-center py-16 text-white/40">
                  Loading certificates…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="td text-center py-16">
                  <div className="flex flex-col items-center gap-2 text-white/20">
                    <Award size={28} />
                    <span className="text-sm">No certificates found</span>
                  </div>
                </td>
              </tr>
            ) : filtered.map(cert => (
              <tr key={cert.id} className="table-row">
                <td className="td">
                  <span className="font-mono text-xs text-white/50">{cert.certId}</span>
                </td>
                <td className="td font-medium text-white/80">{cert.internName}</td>
                <td className="td text-white/55 text-xs max-w-[220px] truncate">{cert.courseName}</td>
                <td className="td text-white/45 text-xs whitespace-nowrap">{cert.completionDate}</td>
                <td className="td">
                  <span className={cn('px-2 py-0.5 rounded-full text-xs font-bold', GRADE_COLORS[cert.grade] ?? 'bg-white/10 text-white/50')}>
                    {cert.grade}
                  </span>
                </td>
                <td className="td">
                  <div className="flex items-center gap-2 min-w-[80px]">
                    <div className="flex-1 h-1.5 bg-white/8 rounded-full overflow-hidden">
                      <div className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${cert.score}%`, backgroundColor: cert.score >= 90 ? '#10b981' : cert.score >= 75 ? '#3b82f6' : '#f59e0b' }} />
                    </div>
                    <span className="text-xs text-white/50 tabular-nums w-7 text-right">{cert.score}%</span>
                  </div>
                </td>
                <td className="td text-white/50 text-xs">{cert.instructorName}</td>
                <td className="td">
                  <div className="flex items-center gap-0.5">
                    <button onClick={() => void handleDownload(cert)} title="Download PDF"
                      className="p-1.5 hover:bg-green-500/10 rounded text-white/25 hover:text-green-400 transition-colors">
                      <Download size={13} />
                    </button>
                    <button onClick={() => handlePrint(cert)} title="Print Certificate"
                      className="p-1.5 hover:bg-white/10 rounded text-white/25 hover:text-white transition-colors">
                      <Printer size={13} />
                    </button>
                    <button onClick={() => void deleteCertificate(cert)} title="Delete"
                      className="p-1.5 hover:bg-red-500/10 rounded text-white/25 hover:text-red-400 transition-colors">
                      <X size={13} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Issue Certificate Modal ────────────────────── */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Issue New Certificate" size="md">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="label">Intern Name *</label>
              <input className="input" placeholder="Full name" value={form.internName}
                onChange={e => setForm(p => ({ ...p, internName: e.target.value }))} autoFocus />
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Course / Program *</label>
              <input className="input" placeholder="Course name" value={form.courseName}
                onChange={e => setForm(p => ({ ...p, courseName: e.target.value }))} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Completion Date *</label>
              <input type="date" className="input" value={form.completionDate}
                onChange={e => setForm(p => ({ ...p, completionDate: e.target.value }))} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Instructor *</label>
              <input className="input" placeholder="Instructor name" value={form.instructorName}
                onChange={e => setForm(p => ({ ...p, instructorName: e.target.value }))} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Grade</label>
              <select className="input" value={form.grade} onChange={e => setForm(p => ({ ...p, grade: e.target.value }))}>
                {['A+', 'A', 'B+', 'B', 'C'].map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="label">Score (%)</label>
              <input type="number" className="input" min={0} max={100} value={form.score}
                onChange={e => setForm(p => ({ ...p, score: Math.min(100, Math.max(0, Number(e.target.value))) }))} />
            </div>
          </div>

          <div className="p-3 bg-brand-500/8 border border-brand-500/15 rounded-lg">
            <span className="text-xs text-white/40">Auto-generated ID: </span>
            <span className="text-xs font-mono text-brand-400 font-semibold">{nextCertId()}</span>
          </div>

          <div className="flex justify-end gap-2">
            <button onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button onClick={() => void addCert()}
              disabled={saving || !form.internName || !form.courseName || !form.completionDate || !form.instructorName}
              className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2">
              <Award size={14} /> {saving ? 'Issuing…' : 'Issue Certificate'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
