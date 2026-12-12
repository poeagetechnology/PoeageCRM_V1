import { useEffect, useRef } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { authService } from '@/services/authService'
import { useAuthStore } from '@/hooks/useAuthStore'
import { PrivateRoute } from '@/routes/PrivateRoute'
import { AppLayout } from '@/components/AppLayout'
import { ToastProvider, useToast } from '@/hooks/useToast'
import { SignInPage } from '@/features/auth/SignInPage'
import { SignUpPage } from '@/features/auth/SignUpPage'
import { SetupWorkspacePage } from '@/features/auth/SetupWorkspacePage'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { ClientsPage } from '@/features/clients/ClientsPage'
import { ClientDetailPage } from '@/features/clients/ClientDetailPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { ProjectDetailPage } from '@/features/projects/ProjectDetailPage'
import { TasksPage } from '@/features/tasks/TasksPage'
import { EmployeesPage } from '@/features/employees/EmployeesPage'
import { PayrollPage } from '@/features/payroll/PayrollPage'
import { ReportsPage } from '@/features/reports/ReportsPage'
import { ProfilePage } from '@/features/profile/ProfilePage'
import { PunchInOutPage } from '@/features/attendance/PunchInOutPage'
import { AttendanceHistoryPage } from '@/features/attendance/AttendanceHistoryPage'
// New modules
import { MessagingPage } from '@/features/messaging/MessagingPage'
import { CalendarPage } from '@/features/calendar/CalendarPage'
import { BillingPage } from '@/features/billing/BillingPage'
import { SubscriptionPage } from '@/features/billing/SubscriptionPage'
import { CertificationsPage } from '@/features/certifications/CertificationsPage'
import { NewsPage } from '@/features/news/NewsPage'
import { AttendancePayrollPage } from '@/features/hrm/AttendancePayrollPage'
// Lead automation
import { LeadDashboardPage } from '@/features/leads/LeadDashboardPage'
import { LeadListPage } from '@/features/leads/LeadListPage'
import { LeadDetailPage } from '@/features/leads/LeadDetailPage'
import { PipelinePage } from '@/features/leads/PipelinePage'
import { DuplicatesPage } from '@/features/leads/DuplicatesPage'
import { ImportPage } from '@/features/leads/ImportPage'
import { LeadReportsPage } from '@/features/leads/LeadReportsPage'
import { LeadSettingsPage } from '@/features/leads/LeadSettingsPage'
import { AdvancedPage } from '@/features/leads/AdvancedPage'
import { NotificationsPage } from '@/features/leads/NotificationsPage'
import { PublicLandingPage } from '@/features/leads/PublicLandingPage'
import { AutomationCenterPage } from '@/features/automations/AutomationCenterPage'
import { LEAD_QUERY_ROOT } from '@/features/leads/shared'

const qc = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
})

function AuthObserver() {
  const { setUser } = useAuthStore()
  const identity = useAuthStore((s) => `${s.user?.uid ?? ''}|${s.user?.workspaceId ?? ''}|${s.user?.role ?? ''}`)
  // Private lead data must not survive a sign-out or a workspace switch.
  useEffect(() => () => qc.removeQueries({ queryKey: [LEAD_QUERY_ROOT] }), [identity])
  const toast = useToast()
  const navigate = useNavigate()
  const toastError = useRef(toast.error)
  toastError.current = toast.error
  useEffect(() => {
    const unsub = authService.onAuthStateChange(async (fbUser) => {
      if (fbUser) {
        // While an account is being created, the sign-up form sets the user itself;
        // a half-written profile read here must not overwrite it.
        const settingUp = authService.isAccountSetupInProgress()
        try {
          const profile = await authService.getProfile(fbUser.uid)
          if (settingUp) return
          if (!profile) {
            setUser(null)
            navigate('/setup-workspace', { replace: true })
            return
          }
          setUser(profile)
        } catch (e) {
          if (settingUp) return
          setUser(null)
          if (fbUser.emailVerified) {
            toastError.current('Unable to load account', e instanceof Error ? e.message : 'Please try signing in again.')
          }
        }
      } else {
        setUser(null)
      }
    })
    return unsub
  }, [setUser, navigate])
  return null
}

export default function App() {
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AuthObserver />
          <Routes>
            <Route path="/signin" element={<SignInPage />} />
            <Route path="/signup" element={<SignUpPage />} />
            <Route path="/setup-workspace" element={<SetupWorkspacePage />} />
            <Route path="/p/:publicId" element={<PublicLandingPage />} />
            <Route
              path="/"
              element={
                <PrivateRoute>
                  <AppLayout />
                </PrivateRoute>
              }
            >
              <Route index element={<Navigate to="/dashboard" replace />} />
              {/* Existing */}
              <Route path="dashboard"          element={<DashboardPage />} />
              <Route path="clients"            element={<ClientsPage />} />
              <Route path="clients/:id"        element={<ClientDetailPage />} />
              <Route path="projects"           element={<ProjectsPage />} />
              <Route path="projects/:id"       element={<ProjectDetailPage />} />
              <Route path="tasks"              element={<TasksPage />} />
              <Route path="employees"          element={<EmployeesPage />} />
              <Route path="payroll"            element={<PayrollPage />} />
              <Route path="reports"            element={<ReportsPage />} />
              <Route path="profile"            element={<ProfilePage />} />
              <Route path="punch-in-out"       element={<PunchInOutPage />} />
              <Route path="attendance-history" element={<AttendanceHistoryPage />} />
              {/* New modules */}
              <Route path="messaging"          element={<MessagingPage />} />
              <Route path="calendar"           element={<CalendarPage />} />
              <Route path="billing"            element={<BillingPage />} />
              <Route path="subscriptions"      element={<SubscriptionPage />} />
              <Route path="certifications"     element={<CertificationsPage />} />
              <Route path="news"               element={<NewsPage />} />
              <Route path="attendance-payroll" element={<AttendancePayrollPage />} />
              {/* Lead automation */}
              <Route path="leads"              element={<LeadListPage />} />
              <Route path="leads/dashboard"    element={<LeadDashboardPage />} />
              <Route path="leads/pipeline"     element={<PipelinePage />} />
              <Route path="leads/duplicates"   element={<DuplicatesPage />} />
              <Route path="leads/import"       element={<ImportPage />} />
              <Route path="leads/reports"      element={<LeadReportsPage />} />
              <Route path="leads/settings"     element={<LeadSettingsPage />} />
              <Route path="leads/advanced"     element={<AdvancedPage />} />
              <Route path="leads/:id"          element={<LeadDetailPage />} />
              <Route path="automations"        element={<AutomationCenterPage />} />
              <Route path="notifications"      element={<NotificationsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
