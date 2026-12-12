import { useState } from 'react'
import { Plus, CreditCard, Download, Pencil, Trash2, Calculator, Printer, FileText, Lock } from 'lucide-react'
import { useForm } from 'react-hook-form'
import {
  Button, Badge, SearchInput, Modal, Input, Select,
  ConfirmDialog, EmptyState, LoadingSpinner, Table,
} from '@/components/ui'
import { LoadError } from '@/components/LoadError'
import { PrintPortal, printAfterRender, afterRender } from '@/components/PrintPortal'
import { SalarySlip, slipFileName, type SlipData } from '@/features/hrm/SalarySlip'
import { payrollService, employeesService } from '@/services/firestoreService'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useLoader } from '@/hooks/useLoader'
import { useToast } from '@/hooks/useToast'
import { useWorkspaceName } from '@/hooks/useWorkspaceName'
import { access } from '@/lib/access'
import { downloadCsv } from '@/lib/csv'
import { localDate, localMonth } from '@/lib/dates'
import { errorMessage } from '@/lib/errors'
import { numberField } from '@/lib/forms'
import { formatCurrency, statusLabels } from '@/lib/utils'
import { downloadElementAsPdf } from '@/utils/downloadPdf'
import type { PayrollRecord, Employee } from '@/types'

const STATUS_OPTIONS = ['draft', 'pending', 'approved', 'paid'].map(v => ({ value: v, label: statusLabels[v] }))

type FormData = Omit<PayrollRecord, 'id' | 'createdAt' | 'employeeName' | 'netPay'>

const n = (value: unknown) => Number(value) || 0
const gross = (r: Partial<PayrollRecord>) => n(r.baseSalary) + n(r.allowances) + n(r.overtimePay) + n(r.incentives)
const netOf = (r: Partial<PayrollRecord>) => gross(r) - n(r.deductions) - n(r.tax)

export function PayrollPage() {
  const role = useAuthStore((s) => s.user?.role)
  if (!access.viewSalaries(role)) {
    return <EmptyState icon={<Lock size={32} />} title="You do not have access to payroll" message="Payroll is available to admins, HR and finance." />
  }
  return <Payroll canWrite={access.writePayroll(role)} />
}

function Payroll({ canWrite }: { canWrite: boolean }) {
  const [records, setRecords] = useState<PayrollRecord[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterPeriod, setFilterPeriod] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<PayrollRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<PayrollRecord | null>(null)
  const [saving, setSaving] = useState(false)
  const [slip, setSlip] = useState<SlipData | null>(null)
  const { success, error: showError } = useToast()
  const company = useWorkspaceName()

  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<FormData>()

  const { loading, error: loadError, reload } = useLoader(async () => {
    const [r, e] = await Promise.all([payrollService.getAll(), employeesService.getAll()])
    setRecords(r.sort((a, b) => b.period.localeCompare(a.period)))
    setEmployees(e)
  })

  const preview = netOf(watch())

  // A record can outlive its employee; keep it selectable when editing.
  const employeeOptions = employees.map(e => ({ value: e.id, label: e.name }))
  if (editing && !employees.some(e => e.id === editing.employeeId)) {
    employeeOptions.push({ value: editing.employeeId, label: `${editing.employeeName} (removed)` })
  }

  const openCreate = () => {
    setEditing(null)
    reset({ employeeId: '', status: 'draft', baseSalary: 0, allowances: 0, deductions: 0, overtimeHours: 0, overtimePay: 0, incentives: 0, tax: 0, period: localMonth() })
    setModalOpen(true)
  }

  const openEdit = (r: PayrollRecord) => { setEditing(r); reset(r); setModalOpen(true) }

  const onSubmit = async (data: FormData) => {
    if (records.some(r => r.id !== editing?.id && r.employeeId === data.employeeId && r.period === data.period)) {
      showError('Record already exists', 'This employee already has a payroll record for that month.')
      return
    }
    if (netOf(data) < 0) {
      showError('Net pay is negative', 'Deductions and tax are larger than the earnings.')
      return
    }
    setSaving(true)
    try {
      const employeeName = employees.find(e => e.id === data.employeeId)?.name || editing?.employeeName || ''
      const record = { ...data, employeeName, netPay: netOf(data) }
      if (editing) await payrollService.update(editing.id, record)
      else await payrollService.create(record)
      setModalOpen(false)
      success('Payroll record saved')
      await reload()
    } catch (e) {
      showError('Could not save the record', errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const onSalaryPick = (employeeId: string) => {
    const salary = employees.find(e => e.id === employeeId)?.monthlySalary
    if (!editing && salary) reset({ ...watch(), employeeId, baseSalary: salary })
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setSaving(true)
    try {
      await payrollService.delete(deleteTarget.id)
      setDeleteTarget(null)
      success('Payroll record deleted')
      await reload()
    } catch (e) {
      showError('Could not delete the record', errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const slipFor = (r: PayrollRecord): SlipData => {
    const emp = employees.find(e => e.id === r.employeeId)
    const lines = (items: [string, number][]) => items.filter(([, value]) => value > 0)
    return {
      employeeName: r.employeeName, employeeId: r.employeeId, designation: emp?.role ?? '', department: emp?.department ?? '', period: r.period,
      earnings: [['Basic Salary', n(r.baseSalary)], ...lines([['Allowances', n(r.allowances)], ['Overtime', n(r.overtimePay)], ['Incentives', n(r.incentives)]])],
      deductions: [['Deductions', n(r.deductions)], ['Tax', n(r.tax)]],
      netPay: n(r.netPay),
    }
  }

  const printSlip = (r: PayrollRecord) => { setSlip(slipFor(r)); printAfterRender() }

  const downloadSlip = async (r: PayrollRecord) => {
    const data = slipFor(r)
    setSlip(data)
    await afterRender()
    try {
      await downloadElementAsPdf('salary-slip', slipFileName(data))
    } catch (e) {
      showError('Unable to download the salary slip', errorMessage(e))
    }
  }

  const filtered = records.filter(r =>
    (r.employeeName || '').toLowerCase().includes(search.toLowerCase()) &&
    (!filterStatus || r.status === filterStatus) &&
    (!filterPeriod || r.period === filterPeriod)
  )

  const exportCsv = () => downloadCsv(`payroll-${filterPeriod || localDate()}.csv`, [
    ['Employee', 'Period', 'Base Salary', 'Allowances', 'Overtime Hours', 'Overtime Pay', 'Incentives', 'Deductions', 'Tax', 'Net Pay', 'Status'],
    ...filtered.map(r => [r.employeeName, r.period, r.baseSalary, r.allowances, r.overtimeHours, r.overtimePay, r.incentives, r.deductions, r.tax, r.netPay, statusLabels[r.status]]),
  ])

  const totalNet = filtered.reduce((s, r) => s + n(r.netPay), 0)
  const totalGross = filtered.reduce((s, r) => s + gross(r), 0)
  const employeeField = register('employeeId', { required: 'Required' })

  return (
    <div className="flex flex-col gap-6 animate-in">
      {slip && <PrintPortal id="salary-slip" width={720}><SalarySlip data={slip} company={company} /></PrintPortal>}

      <div className="page-header flex-wrap gap-3">
        <div>
          <h1 className="page-title">Payroll</h1>
          <p className="text-white/40 text-sm mt-0.5">{records.length} payroll records</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={<Download size={15} />} onClick={exportCsv} disabled={filtered.length === 0}>Export CSV</Button>
          {canWrite && <Button icon={<Plus size={15} />} onClick={openCreate}>New Record</Button>}
        </div>
      </div>

      <LoadError message={loadError} onRetry={reload} />

      <div className="grid grid-cols-3 gap-4">
        <div className="card p-5">
          <div className="text-xs text-white/30 mb-1">Total Gross Pay</div>
          <div className="text-2xl font-display font-bold text-white">{formatCurrency(totalGross)}</div>
          <div className="text-xs text-white/30 mt-1">{filtered.length} records</div>
        </div>
        <div className="card p-5">
          <div className="text-xs text-white/30 mb-1">Total Net Pay</div>
          <div className="text-2xl font-display font-bold text-success">{formatCurrency(totalNet)}</div>
        </div>
        <div className="card p-5">
          <div className="text-xs text-white/30 mb-1">Total Deductions + Tax</div>
          <div className="text-2xl font-display font-bold text-danger">{formatCurrency(totalGross - totalNet)}</div>
        </div>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <SearchInput value={search} onChange={setSearch} placeholder="Search employee…" />
        <input type="month" aria-label="Pay period" className="input w-44" value={filterPeriod} onChange={e => setFilterPeriod(e.target.value)} />
        <select className="input w-36" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">All Statuses</option>
          {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {loading ? <LoadingSpinner /> : filtered.length === 0 ? (
        <EmptyState icon={<CreditCard size={32} />} title="No payroll records" message="Create payroll records for your team members."
          action={canWrite ? <Button icon={<Plus size={15} />} onClick={openCreate} size="sm">New Record</Button> : undefined} />
      ) : (
        <div className="card overflow-hidden">
          <Table headers={['Employee', 'Period', 'Base Salary', 'Additions', 'Deductions', 'Tax', 'Net Pay', 'Status', 'Actions']}>
            {filtered.map(r => (
              <tr key={r.id} className="table-row">
                <td className="td font-medium text-white">{r.employeeName}</td>
                <td className="td text-white/50 font-mono text-xs">{r.period}</td>
                <td className="td text-white/70 text-xs">{formatCurrency(r.baseSalary)}</td>
                <td className="td text-success text-xs">+{formatCurrency(n(r.allowances) + n(r.overtimePay) + n(r.incentives))}</td>
                <td className="td text-danger text-xs">-{formatCurrency(n(r.deductions))}</td>
                <td className="td text-danger text-xs">-{formatCurrency(n(r.tax))}</td>
                <td className="td"><span className="font-semibold text-white">{formatCurrency(r.netPay)}</span></td>
                <td className="td"><Badge status={r.status} /></td>
                <td className="td">
                  <div className="flex gap-1">
                    <button onClick={() => void downloadSlip(r)} title="Download salary slip" className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white"><FileText size={12} /></button>
                    <button onClick={() => printSlip(r)} title="Print salary slip" className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white"><Printer size={12} /></button>
                    {canWrite && (
                      <>
                        <button onClick={() => openEdit(r)} title="Edit" className="p-1.5 hover:bg-white/10 rounded text-white/30 hover:text-white transition-colors"><Pencil size={12} /></button>
                        <button onClick={() => setDeleteTarget(r)} title="Delete" className="p-1.5 hover:bg-danger/10 rounded text-white/30 hover:text-danger transition-colors"><Trash2 size={12} /></button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Payroll Record' : 'New Payroll Record'} size="xl">
        <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-3 gap-4">
          <Select label="Employee" options={employeeOptions} placeholder="Select employee" error={errors.employeeId?.message}
            {...employeeField} onChange={(e) => { void employeeField.onChange(e); onSalaryPick(e.target.value) }} />
          <Input label="Pay Period" type="month" error={errors.period?.message} {...register('period', { required: 'Required' })} />
          <Select label="Status" options={STATUS_OPTIONS} {...register('status')} />

          <div className="col-span-3 border-t border-white/5 pt-4">
            <p className="text-xs text-white/30 uppercase tracking-wider font-medium mb-3">Earnings</p>
            <div className="grid grid-cols-3 gap-4">
              <Input label="Base Salary (₹)" type="number" min="0" step="any" {...register('baseSalary', numberField)} />
              <Input label="Allowances (₹)" type="number" min="0" step="any" {...register('allowances', numberField)} />
              <Input label="Incentives (₹)" type="number" min="0" step="any" {...register('incentives', numberField)} />
              <Input label="Overtime Hours" type="number" min="0" step="any" {...register('overtimeHours', numberField)} />
              <Input label="Overtime Pay (₹)" type="number" min="0" step="any" {...register('overtimePay', numberField)} />
            </div>
          </div>

          <div className="col-span-3 border-t border-white/5 pt-4">
            <p className="text-xs text-white/30 uppercase tracking-wider font-medium mb-3">Deductions</p>
            <div className="grid grid-cols-3 gap-4">
              <Input label="Deductions (₹)" type="number" min="0" step="any" {...register('deductions', numberField)} />
              <Input label="Tax (₹)" type="number" min="0" step="any" {...register('tax', numberField)} />
            </div>
          </div>

          <div className="col-span-3 p-4 bg-white/5 rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2 text-white/40 text-sm"><Calculator size={15} />Calculated Net Pay</div>
            <div className="text-xl font-display font-bold text-success">{formatCurrency(preview)}</div>
          </div>

          <div className="col-span-3 flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save Changes' : 'Create Record'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={handleDelete}
        title="Delete Payroll Record" message={`Delete payroll record for "${deleteTarget?.employeeName}" (${deleteTarget?.period})?`} loading={saving} />
    </div>
  )
}
