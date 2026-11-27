import { useState } from 'react'
import { Clock, LogIn, LogOut, Printer, CheckCircle, XCircle, AlertTriangle, MinusCircle, Settings } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui'
import { useToast } from '@/hooks/useToast'

// ─── Types ───────────────────────────────────────────────
type AttStatus = 'present' | 'absent' | 'late' | 'half-day'

interface Employee {
  id: string
  name: string
  role: string
  department: string
  monthlySalary: number
  phone: string
}

interface PunchRecord {
  employeeId: string
  date: string   // YYYY-MM-DD
  punchIn?: string  // HH:MM
  punchOut?: string
  status: AttStatus
  hoursWorked: number
}

interface DeductionConfig {
  lateDeductionPerInstance: number
  absenceDeductionPerDay: number
}

// ─── Mock Employees ───────────────────────────────────────
const EMPLOYEES: Employee[] = [
  { id: 'e1', name: 'Arjun Mehta',   role: 'Lead Developer',        department: 'Engineering', monthlySalary: 85000, phone: '+91 98765 43210' },
  { id: 'e2', name: 'Priya Sharma',  role: 'UI/UX Designer',        department: 'Design',      monthlySalary: 72000, phone: '+91 91234 56789' },
  { id: 'e3', name: 'Kiran Nair',    role: 'Backend Engineer',      department: 'Engineering', monthlySalary: 78000, phone: '+91 88776 65544' },
  { id: 'e4', name: 'Rajesh Rao',    role: 'QA Engineer',           department: 'Engineering', monthlySalary: 60000, phone: '+91 77665 54433' },
  { id: 'e5', name: 'Meena Das',     role: 'Project Coordinator',   department: 'Operations',  monthlySalary: 55000, phone: '+91 66554 43322' },
]

// ─── Generate Mock Attendance ─────────────────────────────
function generateMockAttendance(): PunchRecord[] {
  const records: PunchRecord[] = []
  const today = new Date()
  const month = today.getMonth()
  const year = today.getFullYear()
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  EMPLOYEES.forEach(emp => {
    for (let d = 1; d <= Math.min(daysInMonth, today.getDate()); d++) {
      const date = new Date(year, month, d)
      if (date.getDay() === 0 || date.getDay() === 6) continue // skip weekends
      const rand = Math.random()
      if (rand < 0.08) {
        records.push({ employeeId: emp.id, date: `${year}-${String(month + 1).padStart(2,'0')}-${String(d).padStart(2,'0')}`, status: 'absent', hoursWorked: 0 })
      } else if (rand < 0.2) {
        const lateHr = 10 + Math.floor(Math.random() * 2)
        const lateMin = Math.floor(Math.random() * 59)
        records.push({
          employeeId: emp.id,
          date: `${year}-${String(month + 1).padStart(2,'0')}-${String(d).padStart(2,'0')}`,
          punchIn: `${String(lateHr).padStart(2,'0')}:${String(lateMin).padStart(2,'0')}`,
          punchOut: '18:30',
          status: 'late', hoursWorked: 18.5 - lateHr - lateMin / 60,
        })
      } else if (rand < 0.25) {
        records.push({ employeeId: emp.id, date: `${year}-${String(month + 1).padStart(2,'0')}-${String(d).padStart(2,'0')}`, punchIn: '09:00', punchOut: '13:00', status: 'half-day', hoursWorked: 4 })
      } else {
        records.push({ employeeId: emp.id, date: `${year}-${String(month + 1).padStart(2,'0')}-${String(d).padStart(2,'0')}`, punchIn: '09:00', punchOut: '18:30', status: 'present', hoursWorked: 9.5 })
      }
    }
  })
  return records
}

const LATE_THRESHOLD = '09:30'

const STATUS_ICON: Record<AttStatus, React.ReactNode> = {
  present:  <CheckCircle  size={14} className="text-green-400" />,
  absent:   <XCircle      size={14} className="text-red-400" />,
  late:     <AlertTriangle size={14} className="text-yellow-400" />,
  'half-day': <MinusCircle size={14} className="text-blue-400" />,
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const STATUS_LABEL: Record<AttStatus, string> = { present: 'Present', absent: 'Absent', late: 'Late', 'half-day': 'Half Day' }

// ─── Salary Slip Print ────────────────────────────────────
function SalarySlip({ emp, records, bonus, config, month, year }: {
  emp: Employee; records: PunchRecord[]; bonus: number; config: DeductionConfig; month: number; year: number
}) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const workingDays = records.filter(r => r.employeeId === emp.id).length
  const totalDays = new Date(year, month + 1, 0).getDate()
  const weekends = Array.from({ length: totalDays }, (_, i) => {
    const d = new Date(year, month, i + 1).getDay()
    return d === 0 || d === 6
  }).filter(Boolean).length
  const totalWorkingDays = totalDays - weekends

  const empRecs = records.filter(r => r.employeeId === emp.id)
  const presentDays = empRecs.filter(r => r.status === 'present' || r.status === 'late').length
  const halfDays = empRecs.filter(r => r.status === 'half-day').length
  const absentDays = empRecs.filter(r => r.status === 'absent').length
  const lateDays = empRecs.filter(r => r.status === 'late').length

  const earnedSalary = Math.round((emp.monthlySalary / totalWorkingDays) * (presentDays + halfDays * 0.5))
  const lateDeduction = lateDays * config.lateDeductionPerInstance
  const absenceDeduction = absentDays * config.absenceDeductionPerDay
  const totalDeductions = lateDeduction + absenceDeduction
  const netPay = earnedSalary - totalDeductions + bonus

  const monthName = new Date(year, month).toLocaleString('default', { month: 'long' })

  return (
    <div id="salary-slip-print" style={{ display: 'none' }} className="print-only">
      <div style={{ maxWidth: 700, margin: '0 auto', padding: '40px 48px', fontFamily: 'Arial, sans-serif', color: '#111' }}>
        {/* Header */}
        <div style={{ background: 'linear-gradient(135deg,#1e3a8a,#3b82f6)', borderRadius: 10, padding: '20px 28px', color: '#fff', marginBottom: 28 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 20, fontWeight: 700 }}>PoeageCRM</div>
              <div style={{ fontSize: 11, opacity: 0.75, marginTop: 2 }}>123 Tech Park, Bengaluru 560001</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 16, fontWeight: 700 }}>SALARY SLIP</div>
              <div style={{ fontSize: 12, opacity: 0.8 }}>{monthName} {year}</div>
            </div>
          </div>
        </div>

        {/* Employee Info */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 24, padding: '16px 0', borderBottom: '1px solid #e5e7eb' }}>
          {[
            ['Employee Name', emp.name], ['Employee ID', emp.id.toUpperCase()],
            ['Designation', emp.role], ['Department', emp.department],
            ['Pay Period', `${monthName} ${year}`], ['Payment Mode', 'Bank Transfer'],
          ].map(([l, v]) => (
            <div key={l}>
              <div style={{ fontSize: 10, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 1 }}>{l}</div>
              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>{v}</div>
            </div>
          ))}
        </div>

        {/* Attendance Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 24 }}>
          {[
            ['Working Days', totalWorkingDays], ['Days Present', presentDays],
            ['Days Absent', absentDays], ['Late Arrivals', lateDays],
          ].map(([l, v]) => (
            <div key={l} style={{ background: '#f9fafb', borderRadius: 8, padding: '12px 14px', textAlign: 'center' }}>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#1e3a8a' }}>{v}</div>
              <div style={{ fontSize: 10, color: '#6b7280', marginTop: 2 }}>{l}</div>
            </div>
          ))}
        </div>

        {/* Earnings & Deductions */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 24 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#1e3a8a', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>Earnings</div>
            {[
              ['Basic Salary', `₹${emp.monthlySalary.toLocaleString('en-IN')}`],
              ['Earned Salary', `₹${earnedSalary.toLocaleString('en-IN')}`],
              ...(bonus > 0 ? [['Bonus', `₹${bonus.toLocaleString('en-IN')}`]] : []),
            ].map(([l, v]) => (
              <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 13, borderBottom: '1px solid #f3f4f6' }}>
                <span style={{ color: '#4b5563' }}>{l}</span><span style={{ fontWeight: 600 }}>{v}</span>
              </div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#dc2626', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>Deductions</div>
            {[
              [`Late Arrivals (${lateDays}×₹${config.lateDeductionPerInstance})`, `−₹${lateDeduction.toLocaleString('en-IN')}`],
              [`Absence (${absentDays}×₹${config.absenceDeductionPerDay})`, `−₹${absenceDeduction.toLocaleString('en-IN')}`],
            ].map(([l, v]) => (
              <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 13, borderBottom: '1px solid #f3f4f6' }}>
                <span style={{ color: '#4b5563' }}>{l}</span><span style={{ fontWeight: 600, color: '#dc2626' }}>{v}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Net Pay */}
        <div style={{ background: '#1e3a8a', borderRadius: 10, padding: '16px 24px', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 }}>
          <div style={{ fontSize: 14, opacity: 0.85 }}>Net Pay</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>₹{netPay.toLocaleString('en-IN')}</div>
        </div>

        {/* Signature */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 20, borderTop: '1px solid #e5e7eb' }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ width: 140, borderTop: '1.5px solid #374151', paddingTop: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Vignesh K</div>
              <div style={{ fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1 }}>Director, PoeageCRM</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────
export function AttendancePayrollPage() {
  const [view, setView] = useState<'attendance' | 'payroll'>('attendance')
  const [records, setRecords] = useState<PunchRecord[]>(generateMockAttendance)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [punchingEmp, setPunchingEmp] = useState<string | null>(null)
  const [config, setConfig] = useState<DeductionConfig>({ lateDeductionPerInstance: 500, absenceDeductionPerDay: 1500 })
  const [bonuses, setBonuses] = useState<Record<string, number>>({})
  const [configOpen, setConfigOpen] = useState(false)
  const [slipEmp, setSlipEmp] = useState<Employee | null>(null)
  const { success } = useToast()

  const today = new Date()
  const todayStr = today.toISOString().split('T')[0]
  const month = today.getMonth()
  const year = today.getFullYear()

  const getTodayRecord = (empId: string) => records.find(r => r.employeeId === empId && r.date === todayStr)

  const punchIn = (empId: string) => {
    const now = new Date()
    const timeStr = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`
    const isLate = timeStr > LATE_THRESHOLD
    const existing = getTodayRecord(empId)
    if (existing) return
    const newRec: PunchRecord = {
      employeeId: empId, date: todayStr,
      punchIn: timeStr, status: isLate ? 'late' : 'present', hoursWorked: 0,
    }
    setRecords(p => [...p, newRec])
    success(`Punched in${isLate ? ' (Late)' : ''}`, `${EMPLOYEES.find(e => e.id === empId)?.name} at ${timeStr}`)
  }

  const punchOut = (empId: string) => {
    const now = new Date()
    const timeStr = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`
    setRecords(p => p.map(r => {
      if (r.employeeId !== empId || r.date !== todayStr || !r.punchIn) return r
      const [inH, inM] = r.punchIn.split(':').map(Number)
      const [outH, outM] = timeStr.split(':').map(Number)
      const hours = (outH * 60 + outM - inH * 60 - inM) / 60
      return { ...r, punchOut: timeStr, hoursWorked: Math.max(0, hours) }
    }))
    success('Punched out', `${EMPLOYEES.find(e => e.id === empId)?.name} at ${timeStr}`)
  }

  // Month grid helpers
  const totalDays = new Date(year, month + 1, 0).getDate()
  const totalWorkingDays = Array.from({ length: totalDays }, (_, i) => {
    const d = new Date(year, month, i + 1).getDay()
    return d !== 0 && d !== 6
  }).filter(Boolean).length

  const getEmpStats = (empId: string) => {
    const empRecs = records.filter(r => r.employeeId === empId)
    return {
      present: empRecs.filter(r => r.status === 'present').length,
      absent: empRecs.filter(r => r.status === 'absent').length,
      late: empRecs.filter(r => r.status === 'late').length,
      halfDay: empRecs.filter(r => r.status === 'half-day').length,
    }
  }

  const calcNetPay = (emp: Employee) => {
    const stats = getEmpStats(emp.id)
    const earned = Math.round((emp.monthlySalary / totalWorkingDays) * (stats.present + stats.late + stats.halfDay * 0.5))
    const deductions = stats.late * config.lateDeductionPerInstance + stats.absent * config.absenceDeductionPerDay
    const bonus = bonuses[emp.id] || 0
    return Math.max(0, earned - deductions + bonus)
  }

  const printSlip = (emp: Employee) => {
    setSlipEmp(emp)
    setTimeout(() => window.print(), 200)
  }

  // Weekly attendance grid (current week)
  const weekStart = new Date(today)
  weekStart.setDate(today.getDate() - today.getDay())
  const weekDates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart)
    d.setDate(weekStart.getDate() + i)
    return d.toISOString().split('T')[0]
  })

  return (
    <div className="flex flex-col gap-6 animate-in">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          #salary-slip-print { display: block !important; }
          @page { margin: 15mm; }
        }
      `}</style>

      {slipEmp && <SalarySlip emp={slipEmp} records={records} bonus={bonuses[slipEmp.id] || 0} config={config} month={month} year={year} />}

      <div className="page-header no-print">
        <div>
          <h1 className="page-title">Attendance & Payroll</h1>
          <p className="text-white/40 text-sm mt-0.5">{EMPLOYEES.length} employees · {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setConfigOpen(true)} className="btn-secondary text-xs flex items-center gap-1.5">
            <Settings size={13} /> Deduction Rules
          </button>
          <div className="flex bg-surface-800 border border-white/10 rounded-lg p-0.5">
            <button onClick={() => setView('attendance')} className={cn('px-3 py-1.5 rounded text-xs font-medium transition-colors', view === 'attendance' ? 'bg-brand-500 text-white' : 'text-white/40 hover:text-white')}>Attendance</button>
            <button onClick={() => setView('payroll')} className={cn('px-3 py-1.5 rounded text-xs font-medium transition-colors', view === 'payroll' ? 'bg-brand-500 text-white' : 'text-white/40 hover:text-white')}>Payroll</button>
          </div>
        </div>
      </div>

      {view === 'attendance' ? (
        <>
          {/* Today's Punch Panel */}
          <div className="card p-5 no-print">
            <h2 className="font-semibold text-white mb-4 flex items-center gap-2">
              <Clock size={15} className="text-brand-400" /> Today — {today.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
              {EMPLOYEES.map(emp => {
                const rec = getTodayRecord(emp.id)
                const isPunchedIn = rec && !rec.punchOut
                const isPunchedOut = rec?.punchOut
                return (
                  <div key={emp.id} className="p-4 rounded-xl border border-white/5 flex flex-col gap-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-brand-500/20 flex items-center justify-center text-xs font-bold text-brand-400">
                        {emp.name.split(' ').map(n => n[0]).join('')}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-white/80 truncate">{emp.name}</div>
                        <div className="text-[10px] text-white/40">{emp.role}</div>
                      </div>
                    </div>
                    {rec ? (
                      <div className="flex flex-col gap-1">
                        {rec.status === 'late' && <span className="text-[10px] text-yellow-400">Late arrival</span>}
                        <div className="text-[10px] text-white/40">In: <span className="text-white/70">{rec.punchIn}</span></div>
                        {rec.punchOut && <div className="text-[10px] text-white/40">Out: <span className="text-white/70">{rec.punchOut}</span></div>}
                        {rec.hoursWorked > 0 && <div className="text-[10px] text-white/40">Hours: <span className="text-green-400">{rec.hoursWorked.toFixed(1)}h</span></div>}
                      </div>
                    ) : (
                      <div className="text-[10px] text-white/25">Not punched in</div>
                    )}
                    <div className="flex gap-1">
                      {!isPunchedIn && !isPunchedOut ? (
                        <button onClick={() => punchIn(emp.id)} className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-green-500/15 hover:bg-green-500/25 text-green-400 rounded-lg text-[11px] font-medium transition-colors">
                          <LogIn size={11} /> In
                        </button>
                      ) : isPunchedIn ? (
                        <button onClick={() => punchOut(emp.id)} className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-red-500/15 hover:bg-red-500/25 text-red-400 rounded-lg text-[11px] font-medium transition-colors">
                          <LogOut size={11} /> Out
                        </button>
                      ) : (
                        <div className="flex-1 flex items-center justify-center text-[10px] text-green-400 gap-1">
                          <CheckCircle size={10} /> Done
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Weekly Attendance Grid */}
          <div className="card overflow-hidden no-print">
            <div className="px-5 py-4 border-b border-white/5">
              <h2 className="font-semibold text-white text-sm">This Week's Attendance</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-white/5">
                    <th className="th text-left">Employee</th>
                    {weekDates.map(d => (
                      <th key={d} className={cn('th text-center', d === todayStr && 'text-brand-400')}>
                        {new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                      </th>
                    ))}
                    <th className="th text-center">Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {EMPLOYEES.map(emp => {
                    const stats = getEmpStats(emp.id)
                    return (
                      <tr key={emp.id} className="table-row">
                        <td className="td">
                          <div className="font-medium text-white/80 text-sm">{emp.name}</div>
                          <div className="text-xs text-white/30">{emp.role}</div>
                        </td>
                        {weekDates.map(d => {
                          const rec = records.find(r => r.employeeId === emp.id && r.date === d)
                          const isWeekend = new Date(d).getDay() === 0 || new Date(d).getDay() === 6
                          const isFuture = d > todayStr
                          return (
                            <td key={d} className="td text-center">
                              {isWeekend ? <span className="text-[10px] text-white/15">—</span>
                              : isFuture ? <span className="text-[10px] text-white/15">·</span>
                              : rec ? STATUS_ICON[rec.status]
                              : <XCircle size={14} className="text-red-400 mx-auto" />}
                            </td>
                          )
                        })}
                        <td className="td">
                          <div className="flex items-center gap-2 text-xs justify-center flex-wrap">
                            <span className="text-green-400">{stats.present}P</span>
                            <span className="text-red-400">{stats.absent}A</span>
                            <span className="text-yellow-400">{stats.late}L</span>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Monthly Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 no-print">
            {EMPLOYEES.map(emp => {
              const stats = getEmpStats(emp.id)
              return (
                <div key={emp.id} className="card p-4">
                  <div className="font-medium text-white/80 text-xs mb-3">{emp.name}</div>
                  <div className="grid grid-cols-2 gap-1 text-[10px]">
                    <div className="flex items-center gap-1 text-green-400"><CheckCircle size={9} />{stats.present} Present</div>
                    <div className="flex items-center gap-1 text-red-400"><XCircle size={9} />{stats.absent} Absent</div>
                    <div className="flex items-center gap-1 text-yellow-400"><AlertTriangle size={9} />{stats.late} Late</div>
                    <div className="flex items-center gap-1 text-blue-400"><MinusCircle size={9} />{stats.halfDay} Half</div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        /* Payroll View */
        <div className="card overflow-hidden no-print">
          <div className="px-5 py-4 border-b border-white/5">
            <h2 className="font-semibold text-white text-sm">
              Salary Calculations — {new Date(year, month).toLocaleString('default', { month: 'long', year: 'numeric' })}
            </h2>
            <p className="text-xs text-white/40 mt-1">
              Deductions: Late −₹{config.lateDeductionPerInstance}/instance · Absent −₹{config.absenceDeductionPerDay}/day
            </p>
          </div>
          <table className="w-full">
            <thead>
              <tr className="border-b border-white/5">
                {['Employee', 'Base Salary', 'Earned', 'Late Ded.', 'Abs. Ded.', 'Bonus', 'Net Pay', 'Slip'].map(h => (
                  <th key={h} className="th">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {EMPLOYEES.map(emp => {
                const stats = getEmpStats(emp.id)
                const earned = Math.round((emp.monthlySalary / totalWorkingDays) * (stats.present + stats.late + stats.halfDay * 0.5))
                const lateDed = stats.late * config.lateDeductionPerInstance
                const absDed = stats.absent * config.absenceDeductionPerDay
                const bonus = bonuses[emp.id] || 0
                const net = Math.max(0, earned - lateDed - absDed + bonus)
                const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`

                return (
                  <tr key={emp.id} className="table-row">
                    <td className="td">
                      <div className="font-medium text-white/80">{emp.name}</div>
                      <div className="text-xs text-white/30">{emp.role}</div>
                    </td>
                    <td className="td text-white/60">{fmt(emp.monthlySalary)}</td>
                    <td className="td text-white/70 font-medium">{fmt(earned)}</td>
                    <td className="td text-red-400 text-xs">{lateDed > 0 ? `−${fmt(lateDed)}` : '—'}</td>
                    <td className="td text-red-400 text-xs">{absDed > 0 ? `−${fmt(absDed)}` : '—'}</td>
                    <td className="td">
                      <input type="number" min={0} value={bonus || ''} placeholder="0"
                        onChange={e => setBonuses(p => ({ ...p, [emp.id]: Number(e.target.value) }))}
                        className="input w-24 text-xs py-1 text-green-400"
                      />
                    </td>
                    <td className="td">
                      <span className={cn('font-bold text-sm', net < emp.monthlySalary * 0.7 ? 'text-red-400' : 'text-green-400')}>
                        {fmt(net)}
                      </span>
                    </td>
                    <td className="td">
                      <button onClick={() => printSlip(emp)} className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white transition-colors" title="Print Salary Slip">
                        <Printer size={13} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="px-5 py-3 border-t border-white/5 flex items-center gap-4 text-xs text-white/40">
            <span>Total Payroll: <strong className="text-white/70">₹{EMPLOYEES.reduce((s, emp) => s + calcNetPay(emp), 0).toLocaleString('en-IN')}</strong></span>
            <span>Working Days This Month: <strong className="text-white/70">{totalWorkingDays}</strong></span>
          </div>
        </div>
      )}

      {/* Deduction Config Modal */}
      <Modal open={configOpen} onClose={() => setConfigOpen(false)} title="Deduction Rules" size="sm">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label className="label">Late Arrival Deduction (₹ per instance)</label>
            <input type="number" className="input" value={config.lateDeductionPerInstance}
              onChange={e => setConfig(p => ({ ...p, lateDeductionPerInstance: Number(e.target.value) }))} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="label">Absence Deduction (₹ per day)</label>
            <input type="number" className="input" value={config.absenceDeductionPerDay}
              onChange={e => setConfig(p => ({ ...p, absenceDeductionPerDay: Number(e.target.value) }))} />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfigOpen(false)} className="btn-secondary">Cancel</button>
            <button onClick={() => setConfigOpen(false)} className="btn-primary">Save Rules</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
