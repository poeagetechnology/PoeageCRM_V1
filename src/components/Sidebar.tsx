import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Users, Briefcase, CheckSquare, UserCog, CreditCard,
  LogOut, Bell, Zap, BarChart2, User, Clock, History, MessageSquare,
  Calendar, FileText, Award, Newspaper, ClipboardList,
  Repeat, Target, Gauge, Columns, Copy, LineChart, Workflow, SlidersHorizontal, FlaskConical,
} from 'lucide-react'
import { useAuthStore } from '@/hooks/useAuthStore'
import { authService } from '@/services/authService'
import { Avatar } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useState } from 'react'
import { useApi, useMe } from '@/features/leads/shared'
import { useChats } from '@/hooks/useChats'
import { access } from '@/lib/access'

interface NavItem {
  to: string
  icon: React.ReactNode
  label: string
}

interface NavGroup {
  label: string
  items: NavItem[]
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Main',
    items: [
      { to: '/dashboard',  icon: <LayoutDashboard size={17} />, label: 'Dashboard' },
      { to: '/clients',    icon: <Users size={17} />,           label: 'Clients' },
      { to: '/projects',   icon: <Briefcase size={17} />,       label: 'Projects' },
      { to: '/tasks',      icon: <CheckSquare size={17} />,     label: 'Tasks' },
      { to: '/reports',    icon: <BarChart2 size={17} />,       label: 'Reports' },
    ],
  },
  {
    label: 'Communication',
    items: [
      { to: '/messaging',  icon: <MessageSquare size={17} />, label: 'Messaging' },
      { to: '/calendar',   icon: <Calendar size={17} />,      label: 'Calendar' },
      { to: '/news',       icon: <Newspaper size={17} />,     label: 'Live News' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/billing',    icon: <FileText size={17} />,       label: 'Billing & Invoices' },
      { to: '/subscriptions', icon: <Repeat size={17} />,      label: 'Subscriptions' },
      { to: '/payroll',    icon: <CreditCard size={17} />,     label: 'Payroll' },
    ],
  },
  {
    label: 'People',
    items: [
      { to: '/employees',          icon: <UserCog size={17} />,      label: 'Employees' },
      { to: '/attendance-payroll', icon: <ClipboardList size={17} />, label: 'Attendance' },
      { to: '/punch-in-out',       icon: <Clock size={17} />,         label: 'Punch In/Out' },
      { to: '/attendance-history', icon: <History size={17} />,       label: 'History' },
      { to: '/certifications',     icon: <Award size={17} />,         label: 'Certifications' },
    ],
  },
]

// Shown when the permission is held. If the lead service is unreachable, roles that
// normally work leads still see the entries and get a clear error on the page.
const LEAD_ITEMS: (NavItem & { permission: string })[] = [
  { to: '/leads/dashboard',  icon: <Gauge size={17} />,             label: 'Lead Dashboard', permission: 'lead.read' },
  { to: '/leads',            icon: <Target size={17} />,            label: 'Leads',          permission: 'lead.read' },
  { to: '/leads/pipeline',   icon: <Columns size={17} />,           label: 'Pipeline',       permission: 'lead.read' },
  { to: '/leads/duplicates', icon: <Copy size={17} />,              label: 'Duplicates',     permission: 'lead.duplicate.review' },
  { to: '/leads/reports',    icon: <LineChart size={17} />,         label: 'Lead Reports',   permission: 'reports.read' },
  { to: '/automations',      icon: <Workflow size={17} />,          label: 'Automations',    permission: 'automation.read' },
  { to: '/leads/settings',   icon: <SlidersHorizontal size={17} />, label: 'Lead Settings',  permission: 'settings.edit' },
  { to: '/leads/advanced',   icon: <FlaskConical size={17} />,      label: 'Advanced',       permission: 'settings.edit' },
]
const LEAD_ROLES = ['admin', 'project_manager', 'team_lead', 'sales_user']
// Matches the Firestore rules: sales users cannot read these modules.
const HIDDEN_FOR_SALES = ['/billing', '/subscriptions', '/employees', '/reports', '/certifications']
// Salaries: admins, HR and finance only.
const SALARY_PAGES = ['/payroll', '/attendance-payroll']

const SYSTEM_ITEMS: NavItem[] = [
  { to: '/profile', icon: <User size={17} />, label: 'Profile & Settings' },
]

export function Sidebar() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const unreadMessages = useChats().chats.reduce((sum, chat) => sum + chat.unread, 0)
  const me = useMe()
  const inbox = useApi<any>(['notifications', 'badge'], '/notifications', { pageSize: 1 })
  const unread: number = inbox.data?.unread ?? 0
  const leadItems = me.data
    ? LEAD_ITEMS.filter(item => me.can(item.permission))
    : me.error?.status === 403 || !LEAD_ROLES.includes(user?.role ?? '') ? [] : LEAD_ITEMS.slice(0, 3)

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await authService.signOut()
    } catch {
      setSigningOut(false)
      return
    }
    logout()
    navigate('/signin')
  }

  return (
    <aside className="w-60 shrink-0 h-screen bg-sidebar border-r border-white/5 flex flex-col sticky top-0">
      {/* Logo */}
      <div className="px-4 py-5 border-b border-white/5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-500 flex items-center justify-center shadow-glow-blue">
            <Zap size={16} className="text-white" fill="white" />
          </div>
          <div>
            <div className="font-display font-bold text-theme text-sm leading-none">PoeageCRM</div>
            <div className="text-theme-faint text-xs mt-0.5">Workspace</div>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 flex flex-col gap-0.5 overflow-y-auto">
        {leadItems.length > 0 && (
          <div className="mb-4">
            <div className="text-theme-faint text-[10px] font-medium uppercase tracking-widest px-3 mb-1.5">Sales</div>
            {leadItems.map(item => (
              <NavLink key={item.to} to={item.to} end={item.to === '/leads'}
                className={({ isActive }) => cn('sidebar-link', isActive && 'active')}>
                {item.icon}
                <span className="flex-1">{item.label}</span>
              </NavLink>
            ))}
          </div>
        )}
        {NAV_GROUPS.map(group => (
          <div key={group.label} className="mb-4">
            <div className="text-theme-faint text-[10px] font-medium uppercase tracking-widest px-3 mb-1.5">
              {group.label}
            </div>
            {group.items
              .filter(item => !SALARY_PAGES.includes(item.to) || access.viewSalaries(user?.role))
              .filter(item => !access.isSales(user?.role) || !HIDDEN_FOR_SALES.includes(item.to))
              .map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => cn('sidebar-link', isActive && 'active')}
              >
                {item.icon}
                <span className="flex-1">{item.label}</span>
                {item.to === '/messaging' && unreadMessages > 0 && (
                  <span className="ml-auto bg-brand-500 text-white text-[10px] rounded-full px-1.5 py-0.5 leading-none font-semibold">
                    {unreadMessages > 99 ? '99+' : unreadMessages}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        ))}

        <div className="text-theme-faint text-[10px] font-medium uppercase tracking-widest px-3 mb-1.5 mt-2">
          System
        </div>
        <NavLink to="/notifications" className={({ isActive }) => cn('sidebar-link', isActive && 'active')}>
          <Bell size={17} />
          Notifications
          {unread > 0 && (
            <span className="ml-auto bg-brand-500 text-white text-[10px] rounded-full px-1.5 py-0.5 leading-none font-semibold">{unread > 99 ? '99+' : unread}</span>
          )}
        </NavLink>
        {SYSTEM_ITEMS.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => cn('sidebar-link', isActive && 'active')}
          >
            {item.icon}
            {item.label}
          </NavLink>
        ))}
      </nav>

      {/* User */}
      <div className="p-3 border-t border-white/5">
        <div className="flex items-center gap-3 p-2 rounded-lg hover:bg-white/5 cursor-pointer group transition-colors">
          <Avatar name={user?.displayName || 'User'} url={user?.photoURL} size="sm" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-theme-muted truncate">{user?.displayName || 'User'}</div>
            <div className="text-xs text-theme-faint truncate">{user?.role || 'member'}</div>
          </div>
          <button
            onClick={handleSignOut}
            disabled={signingOut}
            className="opacity-60 group-hover:opacity-100 p-1 hover:text-danger text-theme-faint transition-all"
            title="Sign out"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </aside>
  )
}
