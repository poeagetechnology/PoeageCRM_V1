import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, CircleDollarSign, Copy, Plus, RefreshCw, Sparkles, Trash2, UserPlus } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { useAuthStore } from '@/hooks/useAuthStore'
import { useToast } from '@/hooks/useToast'
import { clientSubscriptionsService, clientsService } from '@/services/firestoreService'
import { subscriptionService } from '@/services/subscriptionService'
import type {
  BillingInterval,
  Client,
  ClientSubscription,
  ClientSubscriptionStatus,
  PlanChangeRequest,
  Workspace,
  WorkspaceInvite,
  WorkspacePlanId,
} from '@/types'

const PLANS: {
  id: WorkspacePlanId
  name: string
  price: string
  audience: string
}[] = [
  { id: 'starter', name: 'Starter', price: 'Free', audience: 'Individuals and trials' },
  { id: 'growth', name: 'Growth', price: '₹999 / month', audience: 'Small businesses' },
  { id: 'business', name: 'Business', price: '₹1,999 / month', audience: 'Growing companies' },
  { id: 'professional', name: 'Professional', price: '₹3,999 / month', audience: 'Established businesses' },
  { id: 'enterprise', name: 'Enterprise', price: 'Custom pricing', audience: 'Large organizations' },
]

interface SubscriptionForm {
  clientId: string
  name: string
  amount: string
  interval: BillingInterval
  status: ClientSubscriptionStatus
  nextBillingDate: string
  notes: string
}

const blankForm = (): SubscriptionForm => ({
  clientId: '',
  name: '',
  amount: '',
  interval: 'monthly',
  status: 'active',
  nextBillingDate: new Date().toISOString().slice(0, 10),
  notes: '',
})

const formatCurrency = (amount: number) =>
  `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export function SubscriptionPage() {
  const { user } = useAuthStore()
  const { success, info, error } = useToast()
  const errorToast = useRef(error)
  errorToast.current = error
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [requests, setRequests] = useState<PlanChangeRequest[]>([])
  const [invites, setInvites] = useState<WorkspaceInvite[]>([])
  const [subscriptions, setSubscriptions] = useState<ClientSubscription[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [requestingPlan, setRequestingPlan] = useState<WorkspacePlanId | null>(null)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<WorkspaceInvite['role']>('developer')
  const [inviteUrl, setInviteUrl] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ClientSubscription | null>(null)
  const [form, setForm] = useState<SubscriptionForm>(blankForm)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [currentWorkspace, planRequests, clientRows, clientPlans] = await Promise.all([
        subscriptionService.getWorkspace(),
        subscriptionService.getPlanChangeRequests(),
        clientsService.getAll(),
        clientSubscriptionsService.getAll(),
      ])
      const workspaceInvites = currentWorkspace.ownerId === user?.uid
        ? await subscriptionService.getInvites()
        : []
      setWorkspace(currentWorkspace)
      setRequests(planRequests)
      setInvites(workspaceInvites)
      setClients(clientRows)
      setSubscriptions(clientPlans)
    } catch (e) {
      errorToast.current('Unable to load subscriptions', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setLoading(false)
    }
  }, [user?.uid])

  useEffect(() => { void load() }, [load])

  const openNew = () => {
    setEditing(null)
    setForm(blankForm())
    setModalOpen(true)
  }

  const openEdit = (subscription: ClientSubscription) => {
    setEditing(subscription)
    setForm({
      clientId: subscription.clientId,
      name: subscription.name,
      amount: String(subscription.amount),
      interval: subscription.interval,
      status: subscription.status,
      nextBillingDate: subscription.nextBillingDate,
      notes: subscription.notes || '',
    })
    setModalOpen(true)
  }

  const saveClientSubscription = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const client = clients.find((item) => item.id === form.clientId)
    const amount = Number(form.amount)
    if (!client || !Number.isFinite(amount) || amount <= 0) {
      error('Check the subscription details', 'Choose a client and enter an amount greater than zero.')
      return
    }

    setSaving(true)
    try {
      const data = {
        clientId: client.id,
        clientName: client.company || client.name,
        name: form.name.trim(),
        amount,
        interval: form.interval,
        status: form.status,
        nextBillingDate: form.nextBillingDate,
        notes: form.notes.trim(),
      }
      if (editing) await clientSubscriptionsService.update(editing.id, data)
      else await clientSubscriptionsService.create(data)
      setModalOpen(false)
      await load()
      success(editing ? 'Recurring plan updated' : 'Recurring plan created')
    } catch (e) {
      error('Unable to save recurring plan', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const updateClientStatus = async (subscription: ClientSubscription, status: ClientSubscriptionStatus) => {
    try {
      await clientSubscriptionsService.update(subscription.id, { status })
      await load()
      info('Subscription status updated', `Plan marked ${status}.`)
    } catch (e) {
      error('Unable to update plan', e instanceof Error ? e.message : 'Please try again.')
    }
  }

  const generateInvoice = async (subscription: ClientSubscription) => {
    const client = clients.find((item) => item.id === subscription.clientId)
    if (!client) {
      error('Client not found', 'Edit this recurring plan and select a current client.')
      return
    }
    setSaving(true)
    try {
      await subscriptionService.generateInvoice(subscription, client)
      await load()
      success('Invoice created', 'A draft invoice was created; no payment was charged.')
    } catch (e) {
      error('Unable to create invoice', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const requestPlan = async (planId: WorkspacePlanId) => {
    setRequestingPlan(planId)
    try {
      await subscriptionService.requestPlanChange(planId, 'monthly')
      await load()
      success('Plan request submitted', 'The plan stays unchanged until payment and activation are configured.')
    } catch (e) {
      error('Unable to request plan change', e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setRequestingPlan(null)
    }
  }

  const createInvite = async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!workspace || !isWorkspaceOwner) return
      setSaving(true)
      try {
        const inviteId = await subscriptionService.createInvite(inviteEmail, inviteRole)
        const params = new URLSearchParams({ workspaceId: workspace.id, inviteId })
        setInviteUrl(`${window.location.origin}/signup?${params.toString()}`)
        setInviteEmail('')
        await load()
        success('Invitation created', 'Copy the link and send it to the invited person. It expires in 7 days.')
      } catch (e) {
        error('Unable to create invitation', e instanceof Error ? e.message : 'Please try again.')
      } finally {
        setSaving(false)
      }
  }

  const copyInvite = async (url: string) => {
      try {
        await navigator.clipboard.writeText(url)
        success('Invite link copied')
      } catch (e) {
        error('Unable to copy invite link', e instanceof Error ? e.message : 'Copy the link from the text field instead.')
      }
  }

  const revokeInvite = async (inviteId: string) => {
      try {
        await subscriptionService.revokeInvite(inviteId)
        setInviteUrl('')
        await load()
        success('Invitation revoked')
      } catch (e) {
        error('Unable to revoke invitation', e instanceof Error ? e.message : 'Please try again.')
    }
  }

  const pendingRequest = requests.find((request) => request.status === 'pending')
  const isWorkspaceOwner = workspace?.ownerId === user?.uid

  return (
    <div className="flex flex-col gap-6 animate-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Subscriptions</h1>
          <p className="text-white/40 text-sm mt-0.5">Manage your workspace plan and recurring client services.</p>
        </div>
        <Button icon={<Plus size={15} />} onClick={openNew}>New Client Plan</Button>
      </div>

      {isWorkspaceOwner && (
        <section className="card p-5 flex flex-col gap-4">
          <div>
            <h2 className="font-semibold text-theme">Workspace team</h2>
            <p className="text-xs text-theme-soft mt-1">Invite teammates to share this company’s CRM records.</p>
          </div>
          <form onSubmit={createInvite} className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
            <input
              className="input"
              type="email"
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              placeholder="teammate@company.com"
              required
            />
            <select className="input" value={inviteRole} onChange={(event) => setInviteRole(event.target.value as WorkspaceInvite['role'])}>
              <option value="developer">Developer</option>
              <option value="project_manager">Project Manager</option>
              <option value="team_lead">Team Lead</option>
              <option value="sales_user">Sales</option>
              <option value="hr">HR</option>
              <option value="finance">Finance</option>
            </select>
            <Button type="submit" loading={saving} icon={<UserPlus size={14} />}>Create invite</Button>
          </form>
          {inviteUrl && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input className="input min-w-0 flex-1" readOnly value={inviteUrl} aria-label="Invitation link" />
              <Button variant="secondary" icon={<Copy size={14} />} onClick={() => void copyInvite(inviteUrl)}>Copy link</Button>
            </div>
          )}
          {invites.filter((invite) => invite.status === 'pending').map((invite) => (
            <div key={invite.id} className="flex items-center justify-between gap-3 border-t border-white/5 pt-3 text-sm">
              <div className="min-w-0">
                <p className="truncate text-theme">{invite.email}</p>
                <p className="text-xs text-theme-soft">{invite.role} · expires {new Date(invite.expiresAt).toLocaleDateString()}</p>
              </div>
              <button onClick={() => void revokeInvite(invite.id)} className="p-2 text-theme-soft hover:text-danger" title="Revoke invitation">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-theme">Workspace plan</h2>
            <p className="text-xs text-theme-soft mt-1">
              {workspace ? `Current plan: ${PLANS.find((plan) => plan.id === workspace.planId)?.name || workspace.planId}` : 'Loading plan…'}
            </p>
          </div>
          {pendingRequest && (
            <span className="badge bg-yellow-500/10 text-yellow-400">
              Request pending: {PLANS.find((plan) => plan.id === pendingRequest.requestedPlan)?.name}
            </span>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {PLANS.map((plan) => {
            const current = workspace?.planId === plan.id
            return (
              <article key={plan.id} className={`card p-4 flex flex-col gap-3 ${current ? 'border-brand-500/40' : ''}`}>
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-theme">{plan.name}</h3>
                    {current && <Check size={16} className="text-brand-400" />}
                  </div>
                  <p className="text-lg font-bold text-brand-400 mt-2">{plan.price}</p>
                  <p className="text-xs text-theme-soft mt-1">{plan.audience}</p>
                </div>
                <Button
                  size="sm"
                  variant={current ? 'secondary' : 'primary'}
                  loading={requestingPlan === plan.id}
                  disabled={!workspace || !isWorkspaceOwner || current || Boolean(pendingRequest) || loading}
                  onClick={() => void requestPlan(plan.id)}
                >
                  {current ? 'Current plan' : plan.id === 'enterprise' ? 'Request sales contact' : 'Request plan'}
                </Button>
              </article>
            )
          })}
        </div>
        <div className="card p-4 flex gap-3 text-sm text-theme-soft">
          <Sparkles size={17} className="text-brand-400 shrink-0 mt-0.5" />
          <p>
            Online checkout is not connected yet. Paid plan requests are recorded for follow-up and do not change access or charge a payment method.
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-theme">Recurring client services</h2>
            <p className="text-xs text-theme-soft mt-1">Create a draft invoice for each billing period; payments are recorded manually.</p>
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  {['Client', 'Service', 'Amount', 'Interval', 'Next billing', 'Status', 'Actions'].map((heading) => (
                    <th key={heading} className="th">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="td text-center py-12 text-theme-soft">Loading subscriptions…</td></tr>
                ) : subscriptions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="td text-center py-12">
                      <div className="flex flex-col items-center gap-2 text-theme-soft">
                        <CircleDollarSign size={25} />
                        <span className="text-sm">No recurring client plans yet.</span>
                      </div>
                    </td>
                  </tr>
                ) : subscriptions.map((subscription) => (
                  <tr key={subscription.id} className="table-row">
                    <td className="td text-theme-muted">{subscription.clientName}</td>
                    <td className="td text-theme">{subscription.name}</td>
                    <td className="td text-theme">{formatCurrency(subscription.amount)}</td>
                    <td className="td capitalize text-theme-soft">{subscription.interval}</td>
                    <td className="td text-theme-soft">{subscription.nextBillingDate}</td>
                    <td className="td">
                      <span className={`badge ${subscription.status === 'active' ? 'bg-green-500/10 text-green-400' : subscription.status === 'paused' ? 'bg-yellow-500/10 text-yellow-400' : 'bg-white/10 text-theme-soft'}`}>
                        {subscription.status}
                      </span>
                    </td>
                    <td className="td">
                      <div className="flex items-center gap-2">
                        <button className="text-xs text-brand-400 hover:text-brand-300" onClick={() => openEdit(subscription)}>Edit</button>
                        {subscription.status === 'active' && (
                          <button
                            className="text-xs text-theme-soft hover:text-theme disabled:opacity-40"
                            disabled={saving}
                            onClick={() => void generateInvoice(subscription)}
                          >
                            <span className="inline-flex items-center gap-1"><RefreshCw size={11} /> Invoice</span>
                          </button>
                        )}
                        {subscription.status !== 'cancelled' && (
                          <button
                            className="text-xs text-theme-soft hover:text-theme"
                            onClick={() => void updateClientStatus(subscription, subscription.status === 'active' ? 'paused' : 'active')}
                          >
                            {subscription.status === 'active' ? 'Pause' : 'Resume'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Recurring Plan' : 'New Recurring Plan'} size="lg">
        <form onSubmit={saveClientSubscription} className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1 text-sm text-theme-soft">
            Client
            <select className="input" value={form.clientId} required onChange={(event) => setForm({ ...form, clientId: event.target.value })}>
              <option value="">Select a client</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.company || client.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-theme-soft">
            Service name
            <input className="input" value={form.name} required maxLength={100} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Monthly support" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-theme-soft">
            Amount (INR)
            <input className="input" type="number" min="0.01" step="0.01" value={form.amount} required onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-theme-soft">
            Billing interval
            <select className="input" value={form.interval} onChange={(event) => setForm({ ...form, interval: event.target.value as BillingInterval })}>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-theme-soft">
            Next billing date
            <input className="input" type="date" value={form.nextBillingDate} required onChange={(event) => setForm({ ...form, nextBillingDate: event.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-theme-soft">
            Status
            <select className="input" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as ClientSubscriptionStatus })}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1 text-sm text-theme-soft">
            Notes
            <textarea className="input resize-none" rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
          <div className="col-span-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Plan</Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
