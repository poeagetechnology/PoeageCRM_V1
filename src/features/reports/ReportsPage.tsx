import { useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, AreaChart, Area,
} from 'recharts'
import { Download, Users, Briefcase, DollarSign } from 'lucide-react'
import { Button, LoadingSpinner, StatCard } from '@/components/ui'
import { clientsService, projectsService, tasksService, employeesService } from '@/services/firestoreService'
import { LoadError } from '@/components/LoadError'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useLoader } from '@/hooks/useLoader'
import { access } from '@/lib/access'
import { compactMoney, loadMoney, taskVelocity } from '@/lib/analytics'
import { formatCurrency } from '@/lib/utils'

const COLORS = ['#3b82f6', '#10b981', '#a78bfa', '#f59e0b', '#ef4444', '#06b6d4']

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-surface-800 border border-white/10 rounded-lg p-3 shadow-xl text-xs">
      <p className="text-white/60 mb-1.5">{label}</p>
      {payload.map((p: any) => (
        <p key={p.name} style={{ color: p.color }} className="font-medium">
          {p.name}: {p.name === 'Revenue' || p.name === 'Expenses' ? formatCurrency(p.value) : p.value}
        </p>
      ))}
    </div>
  )
}

export function ReportsPage() {
  const role = useAuthStore(s => s.user?.role)
  const [stats, setStats] = useState({ clients: 0, projects: 0, tasks: 0, employees: 0, totalBudget: 0 })
  const [projectStatusData, setProjectStatusData] = useState<{ name: string; value: number }[]>([])
  const [velocity, setVelocity] = useState<{ week: string; created: number; completed: number }[]>([])
  const [deptData, setDeptData] = useState<{ dept: string; headcount: number }[]>([])
  const [money, setMoney] = useState<{ month: string; revenue: number; expenses: number }[] | null>(null)

  const { loading, error, reload } = useLoader(async () => {
    const [clients, projects, tasks, employees, byMonth] = await Promise.all([
      clientsService.getAll(),
      projectsService.getAll(),
      tasksService.getAll(),
      // Sales users cannot read the employee directory.
      access.isSales(role) ? Promise.resolve([]) : employeesService.getAll(),
      loadMoney(role),
    ])
    const current = employees.filter(e => e.status !== 'inactive')
    const totalBudget = projects.reduce((s, p) => s + (p.budget || 0), 0)
    setStats({ clients: clients.length, projects: projects.filter(p => p.status === 'active').length, tasks: tasks.length, employees: current.length, totalBudget })

    const statusCounts = projects.reduce((acc, p) => {
      acc[p.status] = (acc[p.status] || 0) + 1
      return acc
    }, {} as Record<string, number>)
    setProjectStatusData(Object.entries(statusCounts).map(([name, value]) => ({ name, value })))

    const departments = current.reduce((acc, e) => {
      const dept = e.department || 'other'
      acc[dept] = (acc[dept] || 0) + 1
      return acc
    }, {} as Record<string, number>)
    setDeptData(Object.entries(departments).map(([dept, headcount]) => ({ dept: dept === 'hr' ? 'HR' : dept[0].toUpperCase() + dept.slice(1), headcount })).sort((a, b) => b.headcount - a.headcount))
    setVelocity(taskVelocity(tasks))
    setMoney(byMonth)
  })

  if (loading) return <LoadingSpinner />

  return (
    <div className="flex flex-col gap-6 animate-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Reports</h1>
          <p className="text-white/40 text-sm mt-0.5">Business intelligence & analytics</p>
        </div>
        <Button variant="secondary" className="no-print" icon={<Download size={15} />} onClick={() => window.print()}>Export PDF</Button>
      </div>

      <LoadError message={error} onRetry={reload} />

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Clients" value={stats.clients} icon={<Users size={18} />} color="text-brand-400" />
        <StatCard title="Active Projects" value={stats.projects} icon={<Briefcase size={18} />} color="text-accent-400" />
        <StatCard title="Total Budget" value={formatCurrency(stats.totalBudget)} icon={<DollarSign size={18} />} color="text-success" />
        {!access.isSales(role) && <StatCard title="Team Size" value={stats.employees} icon={<Users size={18} />} color="text-warning" />}
      </div>

      {/* Revenue Chart */}
      {money && <div className="card p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="font-semibold text-white">Revenue vs Expenses</h2>
            <p className="text-xs text-white/30 mt-0.5">Paid invoices and paid payroll, last 6 months</p>
          </div>
          <div className="flex items-center gap-4 text-xs text-white/40">
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-brand-400" />Revenue</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-danger/60" />Expenses</span>
          </div>
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={money} margin={{ top: 5, right: 5, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2} />
                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-soft)" />
            <XAxis dataKey="month" tick={{ fill: 'var(--soft-text)', fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: 'var(--soft-text)', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={compactMoney} />
            <Tooltip content={<CustomTooltip />} />
            <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#3b82f6" strokeWidth={2} fill="url(#gRev)" />
            <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#ef4444" strokeWidth={2} fill="transparent" />
          </AreaChart>
        </ResponsiveContainer>
      </div>}

      {/* Middle Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Project Status */}
        <div className="card p-5">
          <h2 className="font-semibold text-white mb-1">Project Status</h2>
          <p className="text-xs text-white/30 mb-4">Distribution by status</p>
          <ResponsiveContainer width="100%" height={150}>
            <PieChart>
              <Pie data={projectStatusData.length ? projectStatusData : [{ name: 'No data', value: 1 }]}
                cx="50%" cy="50%" innerRadius={38} outerRadius={62} paddingAngle={3} dataKey="value">
                {(projectStatusData.length ? projectStatusData : [{ name: 'No data', value: 1 }]).map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ background: 'var(--card-bg)', border: '1px solid var(--border-soft)', color: 'var(--text)', borderRadius: 8, fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
          <div className="flex flex-col gap-1.5 mt-2">
            {projectStatusData.map((d, i) => (
              <div key={d.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-white/50 capitalize">
                  <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                  {d.name.replace('_', ' ')}
                </span>
                <span className="font-medium text-white/70">{d.value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Task Trends */}
        <div className="card p-5 lg:col-span-2">
          <h2 className="font-semibold text-white mb-1">Task Velocity</h2>
          <p className="text-xs text-white/30 mb-4">Tasks created and completed, by 7-day period</p>
          <ResponsiveContainer width="100%" height={190}>
            <BarChart data={velocity} margin={{ top: 5, right: 5, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-soft)" />
              <XAxis dataKey="week" tick={{ fill: 'var(--soft-text)', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: 'var(--soft-text)', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Bar dataKey="created" name="Created" fill="rgba(59,130,246,0.6)" radius={[3, 3, 0, 0]} />
              <Bar dataKey="completed" name="Completed" fill="rgba(16,185,129,0.6)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Headcount */}
      {!access.isSales(role) && <div className="card p-6">
        <h2 className="font-semibold text-white mb-1">Team by Department</h2>
        <p className="text-xs text-white/30 mb-5">Current employees</p>
        {deptData.length === 0 ? <p className="text-sm text-white/30 text-center py-8">No employees yet</p> : (
          <ResponsiveContainer width="100%" height={Math.max(120, deptData.length * 36)}>
            <BarChart data={deptData} layout="vertical" margin={{ top: 0, right: 20, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-soft)" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--soft-text)', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis dataKey="dept" type="category" tick={{ fill: 'var(--soft-text)', fontSize: 11 }} axisLine={false} tickLine={false} width={90} />
              <Tooltip content={<CustomTooltip />} />
              <Bar dataKey="headcount" name="Employees" fill="#3b82f6" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>}
    </div>
  )
}
