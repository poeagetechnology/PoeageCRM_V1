import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Users, Briefcase, CheckSquare, UserCog, CreditCard,
  LogOut, Bell, Zap, BarChart2, User, Clock, History, MessageSquare,
  Calendar, FileText, Award, Newspaper, ClipboardList,
  Repeat,
} from 'lucide-react'
import { useAuthStore } from '@/hooks/useAuthStore'
import { authService } from '@/services/authService'
import { Avatar } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useState } from 'react'

interface NavItem {
  to: string
  icon: React.ReactNode
  label: string
  badge?: number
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
      { to: '/messaging',  icon: <MessageSquare size={17} />, label: 'Messaging', badge: 5 },
      { to: '/calendar',   icon: <Calendar size={17} />,      label: 'Calendar' },
      { to: '/news',       icon: <Newspaper size={17} />,     label: 'Tech News', badge: 1 },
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

const SYSTEM_ITEMS: NavItem[] = [
  { to: '/profile', icon: <User size={17} />, label: 'Profile & Settings' },
]

export function Sidebar() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)

  const handleSignOut = async () => {
    setSigningOut(true)
    await authService.signOut()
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
        {NAV_GROUPS.map(group => (
          <div key={group.label} className="mb-4">
            <div className="text-theme-faint text-[10px] font-medium uppercase tracking-widest px-3 mb-1.5">
              {group.label}
            </div>
            {group.items
              .filter(item => item.to !== '/payroll' || ['admin', 'finance', 'hr'].includes(user?.role || ''))
              .map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => cn('sidebar-link', isActive && 'active')}
              >
                {item.icon}
                <span className="flex-1">{item.label}</span>
                {item.badge != null && item.badge > 0 && (
                  <span className="ml-auto bg-brand-500 text-white text-[10px] rounded-full px-1.5 py-0.5 leading-none font-semibold">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        ))}

        <div className="text-theme-faint text-[10px] font-medium uppercase tracking-widest px-3 mb-1.5 mt-2">
          System
        </div>
        <button className="sidebar-link">
          <Bell size={17} />
          Notifications
          <span className="ml-auto bg-brand-500 text-white text-[10px] rounded-full px-1.5 py-0.5 leading-none font-semibold">3</span>
        </button>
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
            className="opacity-0 group-hover:opacity-100 p-1 hover:text-danger text-theme-faint transition-all"
            title="Sign out"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </aside>
  )
}
