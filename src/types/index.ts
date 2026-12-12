// ─── Auth ───────────────────────────────────────────────
export interface User {
  uid: string;
  email: string;
  displayName: string;
  workspaceId: string;
  invitationId?: string;
  photoURL?: string;
  role: UserRole;
  department?: string;
  createdAt: string;
}

export type WorkspacePlanId = "starter" | "growth" | "business" | "professional" | "enterprise";

export interface Workspace {
  id: string;
  name: string;
  ownerId: string;
  planId: WorkspacePlanId;
  subscriptionStatus: "active" | "pending";
  billingCycle: "monthly" | "yearly";
  createdAt: string;
  updatedAt: string;
}

export interface PlanChangeRequest {
  id: string;
  requestedPlan: WorkspacePlanId;
  billingCycle: "monthly" | "yearly";
  requestedBy: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

export interface WorkspaceInvite {
  id: string;
  email: string;
  role: Exclude<UserRole, "admin" | "super_admin">;
  status: "pending" | "accepted";
  createdAt: string;
  expiresAt: string;
}

export type UserRole =
  | "super_admin"
  | "admin"
  | "project_manager"
  | "team_lead"
  | "sales_user"
  | "developer"
  | "hr"
  | "finance";

// ─── Clients ────────────────────────────────────────────
export interface Client {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  address?: string;
  industry: string;
  status: ClientStatus;
  onboardingStage: OnboardingStage;
  assignedPM?: string;
  totalValue?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type ClientStatus = "active" | "inactive" | "prospect" | "churned";
export type OnboardingStage =
  | "lead"
  | "proposal"
  | "negotiation"
  | "onboarded"
  | "completed";

export interface Contact {
  id: string;
  clientId: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  isPrimary: boolean;
  createdAt: string;
}

// ─── Projects ───────────────────────────────────────────
export interface Project {
  id: string;
  title: string;
  description?: string;
  clientId: string;
  clientName?: string;
  status: ProjectStatus;
  priority: Priority;
  type: ProjectType;
  startDate: string;
  endDate: string;
  budget: number;
  spent: number;
  progress: number;
  projectManagerId?: string;
  projectManagerName?: string;
  teamMemberIds: string[];
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export type ProjectStatus =
  | "planning"
  | "active"
  | "on_hold"
  | "completed"
  | "cancelled";
export type Priority = "low" | "medium" | "high" | "critical";
export type ProjectType = "fixed" | "hourly" | "retainer";

// ─── Tasks ──────────────────────────────────────────────
export interface Task {
  id: string;
  title: string;
  description?: string;
  projectId: string;
  projectName?: string;
  assigneeId?: string;
  assigneeName?: string;
  status: TaskStatus;
  priority: Priority;
  type: TaskType;
  estimatedHours: number;
  spentHours: number;
  startDate?: string;
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export type TaskStatus = "todo" | "in_progress" | "review" | "done";
export type TaskType =
  | "development"
  | "design"
  | "content"
  | "qa"
  | "meeting"
  | "other";

// ─── Employees ──────────────────────────────────────────
export interface Employee {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  department: Department;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  hourlyRate?: number;
  monthlySalary?: number;
  skills: string[];
  joinDate: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export type Department =
  | "engineering"
  | "design"
  | "marketing"
  | "finance"
  | "hr"
  | "operations"
  | "sales";
export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contractor"
  | "intern";
export type EmployeeStatus = "active" | "inactive" | "on_leave";

// ─── Payroll ────────────────────────────────────────────
export interface PayrollRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  period: string;
  baseSalary: number;
  allowances: number;
  deductions: number;
  overtimeHours: number;
  overtimePay: number;
  incentives: number;
  tax: number;
  netPay: number;
  status: PayrollStatus;
  createdAt: string;
}

export type PayrollStatus = "draft" | "pending" | "approved" | "paid";

// ─── Billing ────────────────────────────────────────────
export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  rate: number;
}

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue";

export interface Invoice {
  id: string;
  invoiceNumber: string;
  clientId: string;
  client: string;
  clientEmail: string;
  clientAddress: string;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  lineItems: InvoiceLineItem[];
  taxPct: number;
  discountPct: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Certification {
  id: string;
  certId: string;
  internName: string;
  courseName: string;
  completionDate: string;
  grade: string;
  score: number;
  instructorName: string;
  createdAt: string;
  updatedAt: string;
}

export type BillingInterval = "monthly" | "yearly";
export type ClientSubscriptionStatus = "active" | "paused" | "cancelled";

export interface ClientSubscription {
  id: string;
  clientId: string;
  clientName: string;
  name: string;
  amount: number;
  interval: BillingInterval;
  status: ClientSubscriptionStatus;
  nextBillingDate: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Attendance ─────────────────────────────────────────
export interface AttendanceRecord {
  id: string;
  workspaceId: string;
  userId: string;
  userName: string;
  userEmail: string;
  /** Set when HR records the day for a directory employee. */
  employeeId?: string;
  /** Empty for a day marked absent. */
  punchInTime: string;
  punchOutTime?: string;
  workingHours?: number;
  date: string;
  status: AttendanceStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type AttendanceStatus = "punched_in" | "punched_out" | "absent";

// ─── Calendar ───────────────────────────────────────────
export type EventType = "meeting" | "deadline" | "follow-up" | "review";

export interface CalendarEvent {
  id: string;
  title: string;
  type: EventType;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time: string;
  client: string;
  assignee: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Shared ─────────────────────────────────────────────
export interface SelectOption {
  label: string;
  value: string;
}

export interface PaginationState {
  page: number;
  pageSize: number;
  total: number;
}
