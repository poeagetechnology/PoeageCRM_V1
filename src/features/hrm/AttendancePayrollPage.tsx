import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Clock, LogIn, LogOut, Printer, Download, CheckCircle, XCircle, AlertTriangle, MinusCircle, Settings, Lock } from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'
import { Modal, LoadingSpinner, EmptyState, Button } from '@/components/ui'
import { PrintPortal, printAfterRender, afterRender } from '@/components/PrintPortal'
import { useToast } from '@/hooks/useToast'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useWorkspaceName } from '@/hooks/useWorkspaceName'
import { employeesService, payrollService } from '@/services/firestoreService'
import { attendanceService, type Person } from '@/services/attendanceService'
import { chatService } from '@/services/chatService'
import { hrService } from '@/services/hrService'
import { access } from '@/lib/access'
import { addDays, localDate, localMonth, localTime, parseDate } from '@/lib/dates'
import { calculateSalary, dayStatus, recordsFor, DEFAULT_HR_SETTINGS, type DayStatus, type HrSettings, type SalaryResult } from '@/lib/salary'
import { errorMessage } from '@/lib/errors'
import { downloadElementAsPdf } from '@/utils/downloadPdf'
import { SalarySlip, periodName, slipFileName, type SlipData } from './SalarySlip'
import type { AttendanceRecord, Employee } from '@/types'

const STATUS_ICON: Record<DayStatus, React.ReactNode> = {
  present: <CheckCircle size={14} className="text-green-400 mx-auto" />,
  absent: <XCircle size={14} className="text-red-400 mx-auto" />,
  late: <AlertTriangle size={14} className="text-yellow-400 mx-auto" />,
  'half-day': <MinusCircle size={14} className="text-blue-400 mx-auto" />,
}

const initialsOf = (name: string) => name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()

export function AttendancePayrollPage() {
  const role = useAuthStore((s) => s.user?.role)
  if (!access.viewSalaries(role)) {
    return (
      <EmptyState
        icon={<Lock size={32} />}
        title="Restricted to HR, finance and admins"
        message="Record your own working day on the Punch In/Out page."
        action={<Link to="/punch-in-out" className="btn-primary">Go to Punch In/Out</Link>}
      />
    )
  }
  return <HrPanel />
}

function HrPanel() {
  const role = useAuthStore((s) => s.user?.role)
  const canEdit = access.manageAttendance(role)
  const canWritePayroll = access.writePayroll(role)
  const canEditRules = access.viewSalaries(role)
  const company = useWorkspaceName()
  const { success, error: showError, info } = useToast()

  const [view, setView] = useState<'attendance' | 'payroll'>('attendance')
  const [month, setMonth] = useState(localMonth())
  const [employees, setEmployees] = useState<Employee[]>([])
  const [memberUids, setMemberUids] = useState<Record<string, string>>({})
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [settings, setSettings] = useState<HrSettings>(DEFAULT_HR_SETTINGS)
  const [bonuses, setBonuses] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState('')
  const [configOpen, setConfigOpen] = useState(false)
  const [configDraft, setConfigDraft] = useState<HrSettings>(DEFAULT_HR_SETTINGS)
  const [slip, setSlip] = useState<SlipData | null>(null)

  const today = new Date()
  const todayStr = localDate(today)
  const weekDates = Array.from({ length: 7 }, (_, i) => localDate(addDays(today, i - today.getDay())))

  const loadRecords = useCallback(async () => {
    const now = new Date()
    const weekStart = localDate(addDays(now, -now.getDay()))
    const weekEnd = localDate(addDays(now, 6 - now.getDay()))
    // The chosen month plus the current week, which may fall outside it.
    const [monthly, weekly] = await Promise.all([
      attendanceService.getAttendanceByDateRange(`${month}-01`, `${month}-31`),
      attendanceService.getAttendanceByDateRange(weekStart, weekEnd),
    ])
    setRecords([...new Map([...monthly, ...weekly].map((r) => [r.id, r])).values()])
  }, [month])

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const [staff, members] = await Promise.all([
        employeesService.getAll(),
        chatService.getWorkspaceMembers(),
        loadRecords(),
      ])
      setEmployees(staff.filter((e) => e.status !== 'inactive'))
      setMemberUids(Object.fromEntries(members.filter((m) => m.email).map((m) => [m.email.toLowerCase(), m.uid])))
    } catch (e) {
      setLoadError(errorMessage(e))
    }
    // Rules and bonuses fall back to the defaults if they cannot be read.
    try {
      const [saved, amounts] = await Promise.all([hrService.getSettings(), hrService.getBonuses(month)])
      setSettings(saved)
      setBonuses(amounts)
    } catch (e) {
      setSettings(DEFAULT_HR_SETTINGS)
      setBonuses({})
      showError('Deduction rules and bonuses could not be loaded', errorMessage(e))
    } finally {
      setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, loadRecords])

  useEffect(() => { void load() }, [load])

  const uidOf = (emp: Employee) => memberUids[(emp.email || '').toLowerCase()]
  const personFor = (emp: Employee): Person => ({
    userId: uidOf(emp) ?? `employee:${emp.id}`,
    userName: emp.name,
    userEmail: emp.email || '',
    employeeId: emp.id,
  })
  const daysOf = (emp: Employee) => recordsFor(emp, records, uidOf(emp))
  const salaryOf = (emp: Employee): SalaryResult => calculateSalary(emp, daysOf(emp), month, settings, bonuses[emp.id] || 0)

  const act = async (key: string, action: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await action()
      await loadRecords()
      success(done)
    } catch (e) {
      showError('Could not save attendance', errorMessage(e))
    } finally {
      setBusy('')
    }
  }

  const punchIn = (emp: Employee) =>
    act(emp.id, () => attendanceService.punchIn(personFor(emp)), `${emp.name} punched in at ${localTime(new Date())}`)
  const punchOut = (emp: Employee, record: AttendanceRecord) =>
    act(emp.id, () => attendanceService.punchOut(record.userId, record.id), `${emp.name} punched out at ${localTime(new Date())}`)
  const markAbsent = (emp: Employee, date: string) => {
    if (!window.confirm(`Mark ${emp.name} absent on ${parseDate(date).toDateString()}?`)) return
    void act(emp.id, () => attendanceService.markAbsent(personFor(emp), date), `${emp.name} marked absent`)
  }

  const saveBonus = async (emp: Employee) => {
    try {
      await hrService.saveBonus(month, emp.id, bonuses[emp.id] || 0)
    } catch (e) {
      showError('Could not save the bonus', errorMessage(e))
    }
  }

  const saveConfig = async () => {
    setBusy('config')
    try {
      await hrService.saveSettings(configDraft)
      setSettings(configDraft)
      setConfigOpen(false)
      success('Deduction rules saved')
    } catch (e) {
      showError('Could not save the rules', errorMessage(e))
    } finally {
      setBusy('')
    }
  }

  const sendToPayroll = async (list: Employee[]) => {
    setBusy('payroll')
    try {
      const existing = await payrollService.getAll()
      let saved = 0
      let skipped = 0
      for (const emp of list) {
        const s = salaryOf(emp)
        const current = existing.find((r) => r.employeeId === emp.id && r.period === month)
        // Approved and paid records are final.
        if (current && (current.status === 'approved' || current.status === 'paid')) { skipped++; continue }
        const data = {
          employeeId: emp.id, employeeName: emp.name, period: month,
          baseSalary: s.earned, allowances: 0, deductions: s.lateDeduction + s.absenceDeduction,
          overtimeHours: 0, overtimePay: 0, incentives: s.bonus, tax: 0, netPay: s.net,
        }
        if (current) await payrollService.update(current.id, data)
        else await payrollService.create({ ...data, status: 'draft' })
        saved++
      }
      success(`${saved} payroll record(s) saved for ${periodName(month)}`)
      if (skipped) info(`${skipped} approved or paid record(s) left unchanged`)
    } catch (e) {
      showError('Could not save to payroll', errorMessage(e))
    } finally {
      setBusy('')
    }
  }

  const slipFor = (emp: Employee): SlipData => {
    const s = salaryOf(emp)
    return {
      employeeName: emp.name, employeeId: emp.id, designation: emp.role, department: emp.department, period: month,
      attendance: [['Working Days', s.workingDays], ['Days Present', s.present + s.late], ['Half Days', s.halfDay], ['Days Absent', s.absent], ['Late Arrivals', s.late]],
      earnings: [['Monthly Salary', s.base], ['Earned Salary', s.earned], ...(s.bonus > 0 ? [['Bonus', s.bonus] as [string, number]] : [])],
      deductions: [
        [`Late Arrivals (${s.late} × ${formatCurrency(settings.lateDeduction)})`, s.lateDeduction],
        [`Absence (${s.absent} × ${formatCurrency(settings.absenceDeduction)})`, s.absenceDeduction],
      ],
      // Earnings less deductions, never below zero.
      netPay: s.net,
    }
  }

  const printSlip = (emp: Employee) => {
    setSlip(slipFor(emp))
    printAfterRender()
  }

  const downloadSlip = async (emp: Employee) => {
    const data = slipFor(emp)
    setSlip(data)
    await afterRender()
    try {
      await downloadElementAsPdf('salary-slip', slipFileName(data))
    } catch (e) {
      showError('Unable to download the salary slip', errorMessage(e))
    }
  }

  if (loading) return <LoadingSpinner />

  const salaries = employees.map((emp) => ({ emp, s: salaryOf(emp) }))

  return (
    <div className="flex flex-col gap-6 animate-in">
      {slip && <PrintPortal id="salary-slip" width={720}><SalarySlip data={slip} company={company} /></PrintPortal>}

      <div className="page-header flex-wrap gap-3">
        <div>
          <h1 className="page-title">Attendance & Payroll</h1>
          <p className="text-white/40 text-sm mt-0.5">{employees.length} employees · {periodName(month)}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input type="month" aria-label="Month" className="input w-44" value={month} max={localMonth()}
            onChange={(e) => e.target.value && setMonth(e.target.value)} />
          {canEditRules && (
            <button onClick={() => { setConfigDraft(settings); setConfigOpen(true) }} className="btn-secondary text-xs">
              <Settings size={13} /> Deduction Rules
            </button>
          )}
          <div className="flex bg-surface-800 border border-white/10 rounded-lg p-0.5">
            {(['attendance', 'payroll'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)}
                className={cn('px-3 py-1.5 rounded text-xs font-medium transition-colors capitalize', view === v ? 'bg-brand-500 text-white' : 'text-white/40 hover:text-white')}>
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="card p-4 flex items-center justify-between gap-3 text-sm text-danger">
          <span>Could not load: {loadError}</span>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}

      {employees.length === 0 ? (
        <EmptyState icon={<Clock size={32} />} title="No employees yet"
          message="Add your team on the Employees page to track attendance and salaries."
          action={<Link to="/employees" className="btn-primary">Go to Employees</Link>} />
      ) : view === 'attendance' ? (
        <>
          <div className="card p-5">
            <h2 className="font-semibold text-white mb-4 flex items-center gap-2">
              <Clock size={15} className="text-brand-400" /> Today — {today.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {employees.map((emp) => {
                const rec = daysOf(emp).get(todayStr)
                const isIn = rec?.status === 'punched_in'
                const isOut = rec?.status === 'punched_out'
                const absent = rec?.status === 'absent'
                return (
                  <div key={emp.id} className="p-4 rounded-xl border border-white/5 flex flex-col gap-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-brand-500/20 flex items-center justify-center text-xs font-bold text-brand-400">
                        {initialsOf(emp.name)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-white/80 truncate">{emp.name}</div>
                        <div className="text-[10px] text-white/40 truncate">{emp.role || emp.department}</div>
                      </div>
                    </div>
                    {absent ? (
                      <div className="text-[10px] text-red-400">Marked absent</div>
                    ) : rec ? (
                      <div className="flex flex-col gap-1 text-[10px] text-white/40">
                        {dayStatus(rec, settings) === 'late' && <span className="text-yellow-400">Late arrival</span>}
                        <div>In: <span className="text-white/70">{localTime(new Date(rec.punchInTime))}</span></div>
                        {rec.punchOutTime && <div>Out: <span className="text-white/70">{localTime(new Date(rec.punchOutTime))}</span></div>}
                        {rec.workingHours != null && <div>Hours: <span className="text-green-400">{rec.workingHours.toFixed(1)}h</span></div>}
                      </div>
                    ) : (
                      <div className="text-[10px] text-white/25">Not punched in</div>
                    )}
                    {isOut ? (
                      <div className="flex items-center justify-center text-[10px] text-green-400 gap-1"><CheckCircle size={10} /> Done</div>
                    ) : canEdit && (
                      <div className="flex gap-1">
                        {isIn ? (
                          <button disabled={busy === emp.id} onClick={() => void punchOut(emp, rec)} className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-red-500/15 hover:bg-red-500/25 text-red-400 rounded-lg text-[11px] font-medium disabled:opacity-40">
                            <LogOut size={11} /> Out
                          </button>
                        ) : (
                          <>
                            <button disabled={busy === emp.id} onClick={() => void punchIn(emp)} className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-green-500/15 hover:bg-green-500/25 text-green-400 rounded-lg text-[11px] font-medium disabled:opacity-40">
                              <LogIn size={11} /> In
                            </button>
                            {!absent && (
                              <button disabled={busy === emp.id} onClick={() => markAbsent(emp, todayStr)} className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-lg text-[11px] font-medium disabled:opacity-40">
                                <XCircle size={11} /> Absent
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-5 py-4 border-b border-white/5">
              <h2 className="font-semibold text-white text-sm">This Week's Attendance</h2>
              {canEdit && <p className="text-xs text-white/30 mt-0.5">Select an empty past day to mark it absent.</p>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-white/5">
                    <th className="th text-left">Employee</th>
                    {weekDates.map((d) => (
                      <th key={d} className={cn('th text-center', d === todayStr && '!text-brand-400')}>
                        {parseDate(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {employees.map((emp) => {
                    const days = daysOf(emp)
                    return (
                      <tr key={emp.id} className="table-row">
                        <td className="td">
                          <div className="font-medium text-white/80 text-sm">{emp.name}</div>
                          <div className="text-xs text-white/30">{emp.role}</div>
                        </td>
                        {weekDates.map((d) => {
                          const rec = days.get(d)
                          const weekday = parseDate(d).getDay()
                          const weekend = weekday === 0 || weekday === 6
                          return (
                            <td key={d} className="td text-center">
                              {rec ? <span title={dayStatus(rec, settings)}>{STATUS_ICON[dayStatus(rec, settings)]}</span>
                                : weekend ? <span className="text-white/15">—</span>
                                  : d < todayStr && canEdit
                                    ? <button onClick={() => markAbsent(emp, d)} title="Mark absent" className="w-6 h-6 rounded text-white/25 hover:bg-red-500/10 hover:text-red-400">–</button>
                                    : <span className="text-white/15">·</span>}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {salaries.map(({ emp, s }) => (
              <div key={emp.id} className="card p-4">
                <div className="font-medium text-white/80 text-xs mb-3 truncate">{emp.name}</div>
                <div className="grid grid-cols-2 gap-1 text-[10px]">
                  <div className="flex items-center gap-1 text-green-400"><CheckCircle size={9} />{s.present} Present</div>
                  <div className="flex items-center gap-1 text-red-400"><XCircle size={9} />{s.absent} Absent</div>
                  <div className="flex items-center gap-1 text-yellow-400"><AlertTriangle size={9} />{s.late} Late</div>
                  <div className="flex items-center gap-1 text-blue-400"><MinusCircle size={9} />{s.halfDay} Half</div>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-white/5 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-semibold text-white text-sm">Salary Calculations — {periodName(month)}</h2>
              <p className="text-xs text-white/40 mt-1">
                Deductions: Late −{formatCurrency(settings.lateDeduction)}/instance · Absent −{formatCurrency(settings.absenceDeduction)}/day
              </p>
            </div>
            {canWritePayroll && (
              <Button size="sm" loading={busy === 'payroll'} onClick={() => void sendToPayroll(employees)}>Save all to Payroll</Button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  {['Employee', 'Base Salary', 'Earned', 'Late Ded.', 'Abs. Ded.', 'Bonus', 'Net Pay', 'Slip'].map((h) => (
                    <th key={h} className="th">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {salaries.map(({ emp, s }) => (
                  <tr key={emp.id} className="table-row">
                    <td className="td">
                      <div className="font-medium text-white/80">{emp.name}</div>
                      <div className="text-xs text-white/30">{emp.role}</div>
                    </td>
                    <td className="td text-white/60">{s.base ? formatCurrency(s.base) : <Link to="/employees" className="text-warning text-xs">Set salary</Link>}</td>
                    <td className="td text-white/70 font-medium">{formatCurrency(s.earned)}</td>
                    <td className="td text-red-400 text-xs">{s.lateDeduction > 0 ? `−${formatCurrency(s.lateDeduction)}` : '—'}</td>
                    <td className="td text-red-400 text-xs">{s.absenceDeduction > 0 ? `−${formatCurrency(s.absenceDeduction)}` : '—'}</td>
                    <td className="td">
                      <input type="number" min={0} aria-label={`Bonus for ${emp.name}`} value={bonuses[emp.id] || ''} placeholder="0"
                        onChange={(e) => setBonuses((p) => ({ ...p, [emp.id]: Math.max(0, Number(e.target.value) || 0) }))}
                        onBlur={() => void saveBonus(emp)}
                        className="input w-24 text-xs py-1 text-green-400" />
                    </td>
                    <td className="td font-bold text-green-400">{formatCurrency(s.net)}</td>
                    <td className="td">
                      <div className="flex gap-1">
                        <button onClick={() => void downloadSlip(emp)} className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white" title="Download Salary Slip">
                          <Download size={13} />
                        </button>
                        <button onClick={() => printSlip(emp)} className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white" title="Print Salary Slip">
                          <Printer size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 border-t border-white/5 flex items-center gap-4 text-xs text-white/40 flex-wrap">
            <span>Total Payroll: <strong className="text-white/70">{formatCurrency(salaries.reduce((sum, { s }) => sum + s.net, 0))}</strong></span>
            <span>Working Days: <strong className="text-white/70">{salaries[0]?.s.workingDays}</strong></span>
          </div>
        </div>
      )}

      <Modal open={configOpen} onClose={() => setConfigOpen(false)} title="Deduction Rules" size="sm">
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="label">Late after (time)</span>
            <input type="time" className="input" value={configDraft.lateAfter}
              onChange={(e) => e.target.value && setConfigDraft((p) => ({ ...p, lateAfter: e.target.value }))} />
          </label>
          {([
            ['halfDayHours', 'Half day if worked under (hours)'],
            ['lateDeduction', 'Late Arrival Deduction (₹ per instance)'],
            ['absenceDeduction', 'Absence Deduction (₹ per day)'],
          ] as const).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="label">{label}</span>
              <input type="number" min={0} className="input" value={configDraft[key]}
                onChange={(e) => setConfigDraft((p) => ({ ...p, [key]: Math.max(0, Number(e.target.value) || 0) }))} />
            </label>
          ))}
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfigOpen(false)} className="btn-secondary">Cancel</button>
            <Button loading={busy === 'config'} onClick={() => void saveConfig()}>Save Rules</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
