// What each role may do in the browser. Mirrors firestore.rules, which enforce it.
import type { UserRole } from '@/types'

const oneOf = (role: UserRole | undefined, roles: UserRole[]) => Boolean(role && roles.includes(role))

export const access = {
  isSales: (role?: UserRole) => role === 'sales_user',
  /** Clients, projects, tasks, invoices: sales users have read-only access. */
  writeCrm: (role?: UserRole) => Boolean(role) && role !== 'sales_user',
  manageEmployees: (role?: UserRole) => oneOf(role, ['admin', 'hr']),
  viewSalaries: (role?: UserRole) => oneOf(role, ['admin', 'hr', 'finance']),
  writePayroll: (role?: UserRole) => oneOf(role, ['admin', 'finance']),
  manageAttendance: (role?: UserRole) => oneOf(role, ['admin', 'hr']),
  viewAllAttendance: (role?: UserRole) => oneOf(role, ['admin', 'hr', 'finance']),
}
