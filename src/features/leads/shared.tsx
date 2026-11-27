/* eslint-disable react-refresh/only-export-components -- shared hooks, helpers and small components */
import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { AlertTriangle, Lock, WifiOff, Inbox } from 'lucide-react'
import { Button, LoadingSpinner, Modal } from '@/components/ui'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useToast } from '@/hooks/useToast'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

export const LEAD_QUERY_ROOT = 'crm-leads'

export type Stage = 'new' | 'contacted' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost' | 'nurture'
export const STAGES: Stage[] = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost', 'nurture']
export const LOSS_REASONS = ['no_response', 'budget', 'timing', 'competitor', 'not_a_fit', 'invalid_enquiry']
export const FOLLOW_UP_TYPES = ['call', 'email', 'whatsapp', 'meeting', 'task', 'first_response', 'proposal', 'review', 'onboarding']

export const words = (value: string | null | undefined) =>
  value ? value.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '—'
export const toOptions = (values: readonly string[]) => values.map((v) => ({ value: v, label: words(v) }))
export const dateTime = (value?: string | null) =>
  value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'
export const localInput = (hoursAhead = 24) => {
  const d = new Date(Date.now() + hoursAhead * 3_600_000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
export const toIso = (local: string) => new Date(local).toISOString()

export interface Me {
  uid: string
  role: string
  workspaceId: string
  permissions: Record<string, string>
  teamMemberIds: string[]
}

/** Cache entries are separated by workspace, user and role. */
export function useScope() {
  const user = useAuthStore((s) => s.user)
  return [LEAD_QUERY_ROOT, user?.workspaceId ?? '', user?.uid ?? '', user?.role ?? ''] as const
}

export function useApi<T = any>(key: unknown[], path: string, query?: Record<string, any>, enabled = true) {
  const scope = useScope()
  return useQuery<T, ApiError>({
    queryKey: [...scope, ...key],
    queryFn: () => api.get<T>(path, query),
    enabled,
    retry: (count, error) => count < 1 && (error.status === 0 || error.status >= 500),
  })
}

export function useMe() {
  const me = useApi<Me>(['me'], '/auth/me')
  return { ...me, can: (permission: string) => Boolean(me.data?.permissions[permission]) }
}
export const useLeadSettings = () => useApi<any>(['settings'], '/settings')
export const useMembers = () => useApi<{ items: any[] }>(['members'], '/members')
export const useSources = () => useApi<{ items: any[] }>(['sources'], '/settings/sources')

export const memberName = (members: any[] | undefined, uid?: string | null) =>
  !uid ? 'Unassigned' : members?.find((m) => m.uid === uid)?.name ?? 'Former member'
export const stageLabel = (settings: any, stage: string) => settings?.stageLabels?.[stage] ?? words(stage)

/** A change that reports errors and refreshes lead data on success. */
export function useAction<V = void, R = any>(run: (input: V) => Promise<R>, success?: string, onDone?: (result: R) => void) {
  const client = useQueryClient()
  const toast = useToast()
  return useMutation<R, ApiError, V>({
    mutationFn: run,
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: [LEAD_QUERY_ROOT] })
      if (success) toast.success(success)
      onDone?.(result)
    },
    onError: (error) => toast.error(error.code === 'REVISION_CONFLICT' ? 'This record changed' : 'Action failed', error.message),
  })
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

function Notice({ icon, title, message, action }: { icon: ReactNode; title: string; message: string; action?: ReactNode }) {
  return (
    <div role="status" className="card flex flex-col items-center gap-3 py-12 px-4 text-center">
      <div className="text-theme-faint">{icon}</div>
      <h3 className="font-semibold text-theme">{title}</h3>
      <p className="text-sm text-theme-soft max-w-md">{message}</p>
      {action}
    </div>
  )
}

export const Empty = ({ title, message, action }: { title: string; message: string; action?: ReactNode }) =>
  <Notice icon={<Inbox size={28} />} title={title} message={message} action={action} />

/** Loading, error, permission-denied and offline states in one place. */
export function QueryState<T>({ query, children }: { query: UseQueryResult<T, ApiError>; children: (data: T) => ReactNode }) {
  const online = useOnline()
  const banner = !online && (
    <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
      <WifiOff size={14} /> You are offline. Changes cannot be saved.
    </div>
  )
  if (query.data !== undefined) return <>{banner}{children(query.data)}</>
  if (query.isError) {
    const error = query.error
    if (error.status === 403) {
      return <Notice icon={<Lock size={28} />} title={error.code === 'FEATURE_DISABLED' ? 'Feature is turned off' : 'You do not have access'} message={error.message} />
    }
    return (
      <Notice
        icon={error.code === 'OFFLINE' ? <WifiOff size={28} /> : <AlertTriangle size={28} />}
        title={error.code === 'OFFLINE' ? 'You are offline' : error.status === 404 ? 'Not found' : 'Could not load'}
        message={error.message}
        action={<Button variant="secondary" size="sm" onClick={() => query.refetch()}>Try again</Button>}
      />
    )
  }
  return <>{banner}<LoadingSpinner /></>
}

export function Confirm({ open, title, message, confirmLabel, danger, loading, onConfirm, onClose, children }: {
  open: boolean; title: string; message: string; confirmLabel: string; danger?: boolean; loading?: boolean
  onConfirm: () => void; onClose: () => void; children?: ReactNode
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-theme-muted">{message}</p>
        {children}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </Modal>
  )
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="label">{label}</span>
      {children}
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </label>
  )
}

export function Header({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="page-header flex-wrap gap-3 !mb-0">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="text-theme-soft text-sm mt-0.5">{subtitle}</p>}
      </div>
      <div className="flex gap-2 flex-wrap">{children}</div>
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 flex-wrap" style={{ borderBottom: '1px solid var(--border-soft)' }}>
      {tabs.map(([key, label]) => (
        <button key={key} role="tab" aria-selected={value === key} onClick={() => onChange(key)}
          className={cn('px-3 py-2 text-sm font-medium border-b-2 -mb-px', value === key ? 'border-brand-500 text-theme' : 'border-transparent text-theme-soft')}>
          {label}
        </button>
      ))}
    </div>
  )
}

const TONE: Record<string, string> = {
  new: 'bg-brand-500/10 text-brand-400', won: 'bg-success/10 text-success', lost: 'bg-danger/10 text-danger',
  nurture: 'bg-accent-400/10 text-accent-400', high: 'bg-danger/10 text-danger', success: 'bg-success/10 text-success',
  failed: 'bg-danger/10 text-danger', pending: 'bg-warning/10 text-warning', retrying: 'bg-warning/10 text-warning',
}
export const Pill = ({ value, label }: { value: string; label?: string }) =>
  <span className={cn('badge', TONE[value] ?? 'bg-brand-500/10 text-theme-muted')}>{label ?? words(value)}</span>
