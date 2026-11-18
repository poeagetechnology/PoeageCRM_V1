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

const qc = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
})

function AuthObserver() {
  const { setUser } = useAuthStore()
  const toast = useToast()
  const navigate = useNavigate()
  const toastError = useRef(toast.error)
  toastError.current = toast.error
  useEffect(() => {
    const unsub = authService.onAuthStateChange(async (fbUser) => {
      if (fbUser) {
        try {
          const profile = await authService.getProfile(fbUser.uid)
          if (!profile) {
            setUser(null)
            if (!authService.isAccountSetupInProgress()) {
              navigate('/setup-workspace', { replace: true })
            }
            return
          }
          setUser(profile)
        } catch (e) {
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
        <BrowserRouter>
          <AuthObserver />
          <Routes>
            <Route path="/signin" element={<SignInPage />} />
            <Route path="/signup" element={<SignUpPage />} />
            <Route path="/setup-workspace" element={<SetupWorkspacePage />} />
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
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
