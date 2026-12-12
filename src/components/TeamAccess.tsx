// Who can sign in to this workspace, and invitations to join it. Admins only.
import { useState, type FormEvent } from 'react'
import { Copy, Trash2, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui'
import { LoadError } from '@/components/LoadError'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useLoader } from '@/hooks/useLoader'
import { useToast } from '@/hooks/useToast'
import { chatService, type WorkspaceChatMember } from '@/services/chatService'
import { subscriptionService } from '@/services/subscriptionService'
import { errorMessage } from '@/lib/errors'
import type { WorkspaceInvite } from '@/types'

const ROLE_OPTIONS: [WorkspaceInvite['role'], string][] = [
  ['developer', 'Developer'],
  ['project_manager', 'Project Manager'],
  ['team_lead', 'Team Lead'],
  ['sales_user', 'Sales'],
  ['hr', 'HR'],
  ['finance', 'Finance'],
]

const roleName = (role: string) => ROLE_OPTIONS.find(([value]) => value === role)?.[1] ?? (role === 'admin' ? 'Admin' : role)

export function TeamAccess({ initialEmail = '' }: { initialEmail?: string }) {
  const role = useAuthStore((s) => s.user?.role)
  if (role !== 'admin') return null
  return <Panel key={initialEmail} initialEmail={initialEmail} />
}

function Panel({ initialEmail }: { initialEmail: string }) {
  const workspaceId = useAuthStore((s) => s.user?.workspaceId)
  const { success, error: showError } = useToast()
  const [members, setMembers] = useState<WorkspaceChatMember[]>([])
  const [invites, setInvites] = useState<WorkspaceInvite[]>([])
  const [email, setEmail] = useState(initialEmail)
  const [inviteRole, setInviteRole] = useState<WorkspaceInvite['role']>('developer')
  const [inviteUrl, setInviteUrl] = useState('')
  const [saving, setSaving] = useState(false)

  const { error, reload } = useLoader(async () => {
    const [memberRows, inviteRows] = await Promise.all([chatService.getWorkspaceMembers(), subscriptionService.getInvites()])
    setMembers(memberRows)
    setInvites(inviteRows)
  })

  const createInvite = async (event: FormEvent) => {
    event.preventDefault()
    const address = email.trim().toLowerCase()
    if (members.some((m) => m.email.toLowerCase() === address)) {
      showError('Already a member', `${address} can already sign in to this workspace.`)
      return
    }
    setSaving(true)
    try {
      const inviteId = await subscriptionService.createInvite(address, inviteRole)
      const params = new URLSearchParams({ workspaceId: workspaceId!, inviteId })
      setInviteUrl(`${window.location.origin}/signup?${params.toString()}`)
      setEmail('')
      success('Invitation created', 'Copy the link and send it to the invited person. It expires in 7 days.')
      await reload()
    } catch (e) {
      showError('Unable to create invitation', errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      success('Invite link copied')
    } catch {
      showError('Unable to copy invite link', 'Copy the link from the text field instead.')
    }
  }

  const revoke = async (inviteId: string) => {
    try {
      await subscriptionService.revokeInvite(inviteId)
      setInviteUrl('')
      success('Invitation revoked')
      await reload()
    } catch (e) {
      showError('Unable to revoke invitation', errorMessage(e))
    }
  }

  const pending = invites.filter((invite) => invite.status === 'pending' && Date.parse(invite.expiresAt) > Date.now())

  return (
    <section className="card p-5 flex flex-col gap-4">
      <div>
        <h2 className="font-semibold text-theme">Workspace team</h2>
        <p className="text-xs text-theme-soft mt-1">
          Invite teammates to sign in. They need an account for Punch In/Out and Messaging.
        </p>
      </div>
      <LoadError message={error} onRetry={reload} />
      <form onSubmit={createInvite} className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" required />
        <select className="input" aria-label="Role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as WorkspaceInvite['role'])}>
          {ROLE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <Button type="submit" loading={saving} icon={<UserPlus size={14} />}>Create invite</Button>
      </form>
      {inviteUrl && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className="input min-w-0 flex-1" readOnly value={inviteUrl} aria-label="Invitation link" />
          <Button variant="secondary" icon={<Copy size={14} />} onClick={() => void copyInvite()}>Copy link</Button>
        </div>
      )}
      {pending.map((invite) => (
        <div key={invite.id} className="flex items-center justify-between gap-3 border-t border-white/5 pt-3 text-sm">
          <div className="min-w-0">
            <p className="truncate text-theme">{invite.email}</p>
            <p className="text-xs text-theme-soft">Invited as {roleName(invite.role)} · expires {new Date(invite.expiresAt).toLocaleDateString()}</p>
          </div>
          <button onClick={() => void revoke(invite.id)} className="p-2 text-theme-soft hover:text-danger" title="Revoke invitation">
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      {members.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-white/5 pt-3">
          {members.map((m) => (
            <span key={m.uid} className="badge bg-white/5 text-theme-muted" title={m.email}>{m.displayName} · {roleName(m.role)}</span>
          ))}
        </div>
      )}
    </section>
  )
}
