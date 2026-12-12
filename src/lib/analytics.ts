// Figures for the Dashboard and Reports, computed from workspace records.
import { invoicesService, payrollService } from '@/services/firestoreService'
import { localDate, localMonth } from '@/lib/dates'
import { access } from '@/lib/access'
import type { Invoice, PayrollRecord, Task, UserRole } from '@/types'

export const invoiceTotal = (inv: Invoice) => {
  const subtotal = (inv.lineItems || []).reduce((sum, item) => sum + (item.quantity || 0) * (item.rate || 0), 0)
  const discounted = subtotal * (1 - (inv.discountPct || 0) / 100)
  return discounted * (1 + (inv.taxPct || 0) / 100)
}

/** The last `count` months, oldest first, as YYYY-MM with a short label. */
export function lastMonths(count: number) {
  const now = new Date()
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1)
    return { key: localMonth(date), month: date.toLocaleDateString('en-US', { month: 'short' }) }
  })
}

/** Revenue is paid invoices by issue month; expenses are paid payroll by period. */
export function moneyByMonth(invoices: Invoice[], payroll: PayrollRecord[], count = 6) {
  return lastMonths(count).map(({ key, month }) => ({
    month,
    revenue: Math.round(invoices.filter(i => i.status === 'paid' && i.issueDate?.startsWith(key)).reduce((s, i) => s + invoiceTotal(i), 0)),
    expenses: Math.round(payroll.filter(p => p.status === 'paid' && p.period?.startsWith(key)).reduce((s, p) => s + (p.netPay || 0), 0)),
  }))
}

/** Null for roles that may not see salaries. */
export async function loadMoney(role?: UserRole) {
  if (!access.viewSalaries(role)) return null
  const [invoices, payroll] = await Promise.all([invoicesService.getAll(), payrollService.getAll()])
  return moneyByMonth(invoices, payroll)
}

const toDay = (value: unknown) => {
  if (typeof value === 'string') return value.slice(0, 10)
  const date = (value as { toDate?: () => Date } | undefined)?.toDate?.()
  return date ? localDate(date) : ''
}

/** Tasks created and completed in each of the last `count` seven-day windows. */
export function taskVelocity(tasks: Task[], count = 6) {
  const now = new Date()
  return Array.from({ length: count }, (_, i) => {
    const back = (count - 1 - i) * 7
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back - 6)
    const from = localDate(start)
    const to = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back))
    const within = (day: string) => day >= from && day <= to
    return {
      week: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      created: tasks.filter(t => within(toDay(t.createdAt))).length,
      // A finished task's last change is taken as when it was completed.
      completed: tasks.filter(t => t.status === 'done' && within(toDay((t as { updatedAt?: unknown }).updatedAt))).length,
    }
  })
}

export const compactMoney = (value: number) =>
  `₹${new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`
