// Salary for a month, worked out from attendance records.
import { localDate, localTime } from '@/lib/dates'
import type { AttendanceRecord, Employee } from '@/types'

export interface HrSettings {
  /** HH:MM. A punch-in after this time is late. */
  lateAfter: string
  /** A closed day shorter than this counts as half a day. */
  halfDayHours: number
  lateDeduction: number
  absenceDeduction: number
}

export const DEFAULT_HR_SETTINGS: HrSettings = {
  lateAfter: '09:30',
  halfDayHours: 4,
  lateDeduction: 500,
  absenceDeduction: 1500,
}

export type DayStatus = 'present' | 'late' | 'half-day' | 'absent'

export function dayStatus(record: AttendanceRecord, settings: HrSettings): DayStatus {
  if (record.status === 'absent') return 'absent'
  if (record.status === 'punched_out' && (record.workingHours ?? 0) < settings.halfDayHours) return 'half-day'
  return record.punchInTime && localTime(new Date(record.punchInTime)) > settings.lateAfter ? 'late' : 'present'
}

/** Monday to Friday. `month` is YYYY-MM. */
export function workingDays(month: string) {
  const [year, m] = month.split('-').map(Number)
  const days = new Date(year, m, 0).getDate()
  let count = 0
  for (let day = 1; day <= days; day++) {
    const weekday = new Date(year, m - 1, day).getDay()
    if (weekday !== 0 && weekday !== 6) count++
  }
  return count
}

/**
 * The records belonging to an employee, one per date. An employee is linked to a
 * sign-in account by email; records entered by HR also carry the employee ID.
 */
export function recordsFor(employee: Employee, records: AttendanceRecord[], memberUid?: string) {
  const email = (employee.email || '').trim().toLowerCase()
  const byDate = new Map<string, AttendanceRecord>()
  for (const record of records) {
    const mine = record.employeeId === employee.id
      || (memberUid !== undefined && record.userId === memberUid)
      || (email !== '' && (record.userEmail || '').toLowerCase() === email)
    if (!mine) continue
    // A closed record wins over an open one left on the same date.
    if (byDate.get(record.date)?.status !== 'punched_out') byDate.set(record.date, record)
  }
  return byDate
}

export interface SalaryResult {
  workingDays: number
  present: number
  late: number
  halfDay: number
  absent: number
  base: number
  earned: number
  lateDeduction: number
  absenceDeduction: number
  bonus: number
  net: number
}

export function calculateSalary(
  employee: Employee,
  days: Map<string, AttendanceRecord>,
  month: string,
  settings: HrSettings,
  bonus = 0,
): SalaryResult {
  const count = { present: 0, late: 0, 'half-day': 0, absent: 0 }
  for (const [date, record] of days) {
    if (date.startsWith(month) && date <= localDate()) count[dayStatus(record, settings)]++
  }
  const total = workingDays(month)
  const base = Number(employee.monthlySalary) || 0
  // Weekend work never pays more than the full month.
  const attended = Math.min(total, count.present + count.late + count['half-day'] * 0.5)
  const earned = Math.round((base / total) * attended)
  const lateDeduction = count.late * settings.lateDeduction
  const absenceDeduction = count.absent * settings.absenceDeduction
  return {
    workingDays: total,
    present: count.present,
    late: count.late,
    halfDay: count['half-day'],
    absent: count.absent,
    base,
    earned,
    lateDeduction,
    absenceDeduction,
    bonus,
    net: Math.max(0, earned - lateDeduction - absenceDeduction + bonus),
  }
}
