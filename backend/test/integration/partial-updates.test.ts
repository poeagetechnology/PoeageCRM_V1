// Regression: a partial request changes only what it names, and an automation's own
// assignment does not cancel the rest of its run.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import type { INestApplicationContext } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { JobRunner } from '../../src/jobs/job-runner'
import { WorkerModule } from '../../src/worker.module'
import { Harness, inHours, leadInput, startHarness, TestUser } from './harness'

describe('partial updates and automation rules', () => {
  let h: Harness
  let worker: INestApplicationContext
  let ws: { id: string; admin: TestUser }
  let sales: TestUser
  let other: TestUser

  before(async () => {
    h = await startHarness()
    worker = await NestFactory.createApplicationContext(WorkerModule.register(h.config, h.clock), { logger: false })
    ws = await h.createWorkspace('partial')
    sales = await h.createUser('sales_user', ws.id, 'sam')
    other = await h.createUser('sales_user', ws.id, 'sue')
    const settings = await ok(ws.admin, 'GET', '/settings')
    await ok(ws.admin, 'PATCH', '/settings', {
      revision: settings.revision, changes: { assignment: { strategy: 'default_owner', defaultOwnerId: sales.uid } },
    })
  })

  after(async () => {
    await worker.close()
    await h.close()
  })

  async function ok(user: TestUser | null, method: string, path: string, body?: unknown): Promise<any> {
    const response = await h.api(user, method, path, body)
    assert.ok(response.status < 300, `${method} ${path} -> ${response.status} ${response.text}`)
    return response.body
  }
  const drain = async () => {
    const runner = worker.get(JobRunner)
    for (let pass = 0; pass < 40; pass++) if (!await runner.tick()) return
    assert.fail('the job queue did not drain')
  }
  const rule = async (id: string) => (await ok(ws.admin, 'GET', '/automations/rules')).items.find((r: any) => r.id === id)
  const definition = (r: any) => ({
    name: r.name, description: r.description, trigger: r.trigger, conditions: r.conditions, actions: r.actions, limits: r.limits,
    version: r.version, starterKey: r.starterKey,
  })
  const newLead = async (extra: Record<string, unknown> = {}) => (await ok(ws.admin, 'POST', '/leads', leadInput(extra))).lead
  const lead = (id: string, user = ws.admin) => ok(user, 'GET', `/leads/${id}`)
  const move = async (id: string, body: Record<string, unknown>, user = ws.admin) =>
    h.api(user, 'POST', `/leads/${id}/status`, { revision: (await lead(id, user)).revision, ...body })
  const documents = async (name: 'leadAutomationRuns' | 'leadFollowUps' | 'leadNotifications', leadId: string) =>
    (await h.store.col(ws.id, name).where('leadId', '==', leadId).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as any)

  describe('rule updates', () => {
    const id = 'starter-website_enquiry'

    before(() => ok(ws.admin, 'POST', '/automations/starters'))

    it('enables, pauses, resumes and disables with the payloads the Automation Center sends', async () => {
      const original = definition(await rule(id))
      const steps: [Record<string, boolean>, boolean, boolean][] = [
        [{ enabled: true, paused: false }, true, false],
        [{ paused: true }, true, true],
        [{ paused: false }, true, false],
        [{ enabled: false, paused: false }, false, false],
        [{ enabled: true }, true, false],
      ]
      for (const [body, enabled, paused] of steps) {
        await ok(ws.admin, 'PATCH', `/automations/rules/${id}`, body)
        const saved = await rule(id)
        assert.deepEqual([saved.enabled, saved.paused], [enabled, paused], JSON.stringify(body))
        assert.deepEqual(definition(saved), original, `omitted fields changed after ${JSON.stringify(body)}`)
      }
    })

    it('keeps an enabled, paused rule that way when its definition is edited', async () => {
      await ok(ws.admin, 'PATCH', `/automations/rules/${id}`, { enabled: true, paused: true })
      const before_ = await rule(id)
      const { name: _name, version, starterKey: _key, ...edit } = definition(before_)
      await ok(ws.admin, 'PATCH', `/automations/rules/${id}`, { ...edit, name: 'Renamed enquiry', version })
      const saved = await rule(id)
      assert.deepEqual([saved.name, saved.enabled, saved.paused, saved.trigger], ['Renamed enquiry', true, true, 'lead.created'])
      await ok(ws.admin, 'PATCH', `/automations/rules/${id}`, { name: before_.name })
      assert.equal((await rule(id)).trigger, 'lead.created')
      await ok(ws.admin, 'PATCH', `/automations/rules/${id}`, { paused: false })
    })

    it('separates omitted values from cleared ones', async () => {
      const created = await ok(ws.admin, 'POST', '/automations/rules', {
        name: 'limits', description: 'text', trigger: 'lead.converted', conditions: [], actions: [{ type: 'add_note', params: { message: 'm' } }],
        limits: { maxRunsPerLead: 2, cooldownMinutes: 30 },
      })
      await ok(ws.admin, 'PATCH', `/automations/rules/${created.id}`, { limits: { maxRunsPerLead: 3 } })
      assert.deepEqual((await rule(created.id)).limits, { maxRunsPerLead: 3, cooldownMinutes: 30 })
      await ok(ws.admin, 'PATCH', `/automations/rules/${created.id}`, { limits: { cooldownMinutes: null }, description: '' })
      const cleared = await rule(created.id)
      assert.deepEqual(cleared.limits, { maxRunsPerLead: 3, cooldownMinutes: null })
      assert.equal(cleared.description, '')
      for (const field of ['name', 'trigger', 'conditions', 'actions', 'enabled', 'paused']) {
        const response = await h.api(ws.admin, 'PATCH', `/automations/rules/${created.id}`, { [field]: null })
        assert.equal(response.status, 400, `${field}: null was accepted`)
      }
      assert.equal((await h.api(ws.admin, 'PATCH', `/automations/rules/${created.id}`, { name: '' })).status, 400)
    })
  })

  describe('automation runs', () => {
    it('website starter assigns, creates the follow-up and notifies once, even when replayed', async () => {
      await ok(ws.admin, 'POST', '/automations/starters')
      await ok(ws.admin, 'PATCH', '/automations/rules/starter-website_enquiry', { enabled: true, paused: false })
      const form = await ok(ws.admin, 'POST', '/intake-forms', { name: 'site', mode: 'public', source: 'website' })
      await ok(null, 'POST', `/intake/forms/${form.id}`, { name: 'Web Person', company: 'Web Co', email: 'web@partial.test' })
      const found = await h.store.col(ws.id, 'leads').where('company', '==', 'Web Co').get()
      const leadId = found.docs[0].id
      await drain()

      const snapshot = async () => {
        const [runs, followUps, notifications, current] = await Promise.all([
          documents('leadAutomationRuns', leadId), documents('leadFollowUps', leadId), documents('leadNotifications', leadId), lead(leadId),
        ])
        return { runs, followUps, notifications, owner: current.assignedTo }
      }
      const first = await snapshot()
      assert.equal(first.owner, sales.uid)
      const run = first.runs.find((r: any) => r.ruleId === 'starter-website_enquiry')
      assert.deepEqual(run.actions.map((a: any) => a.status), ['success', 'success', 'success'])
      assert.deepEqual(first.followUps.map((f: any) => [f.type, f.ownerId]), [['first_response', sales.uid]])
      assert.equal(first.notifications.filter((n: any) => n.userId === sales.uid && n.title === 'New website enquiry').length, 1)

      await h.store.doc(ws.id, 'leadJobs', `event-created-${leadId}`).update({ state: 'pending', attempts: 0 })
      await h.store.doc(ws.id, 'leadAutomationRuns', run.id).update({ status: 'retrying', actions: run.actions.map((a: any) => ({ ...a, status: 'pending' })) })
      await h.store.doc(ws.id, 'leadJobs', `run-${run.id}`).update({ state: 'pending', attempts: 0 })
      await drain()
      const second = await snapshot()
      assert.deepEqual(
        [second.runs.length, second.followUps.length, second.notifications.length, second.owner],
        [first.runs.length, first.followUps.length, first.notifications.length, first.owner],
      )
    })

    it('runs the later actions after its own assignment satisfied no longer "owner is empty"', async () => {
      const created = await ok(ws.admin, 'POST', '/automations/rules', {
        name: 'unowned', trigger: 'lead.created', enabled: true,
        conditions: [{ field: 'source', op: 'eq', value: 'event' }, { field: 'assignedTo', op: 'empty' }],
        actions: [
          { type: 'assign_owner' },
          { type: 'create_follow_up', params: { followUpType: 'task', title: 'after assignment', dueInBusinessMinutes: 60 } },
          { type: 'notify', params: { target: 'owner', message: 'after assignment' }, delayBusinessMinutes: 60 },
        ],
      })
      const target = await newLead({ source: 'event' })
      await drain()
      h.clock.advance(5 * 86_400_000)
      await drain()
      h.clock.reset()
      const run = (await documents('leadAutomationRuns', target.id)).find((r: any) => r.ruleId === created.id)
      assert.deepEqual(run.actions.map((a: any) => `${a.type}:${a.status}`),
        ['assign_owner:success', 'create_follow_up:success', 'notify:success'])
    })

    it('still skips a later action when someone else changes what the rule depends on', async () => {
      const created = await ok(ws.admin, 'POST', '/automations/rules', {
        name: 'reassigned', trigger: 'lead.created', enabled: true,
        conditions: [{ field: 'source', op: 'eq', value: 'referral' }, { field: 'assignedTo', op: 'empty' }],
        actions: [{ type: 'assign_owner' }, { type: 'notify', params: { target: 'owner', message: 'later' }, delayBusinessMinutes: 60 }],
      })
      const target = await newLead({ source: 'referral' })
      await drain()
      const current = await lead(target.id)
      await ok(ws.admin, 'POST', `/leads/${target.id}/assign`, { revision: current.revision, assigneeId: other.uid })
      h.clock.advance(5 * 86_400_000)
      await drain()
      h.clock.reset()
      const run = (await documents('leadAutomationRuns', target.id)).find((r: any) => r.ruleId === created.id)
      assert.deepEqual(run.actions.map((a: any) => `${a.status}:${a.detail}`).slice(1), ['skipped:conditions_no_longer_met'])
    })
  })

  describe('lead edits', () => {
    it('changes one qualification answer and keeps the others', async () => {
      const target = await newLead({ qualification: { need: 'CRM', budget: '5L', decisionMaker: true } })
      const edited = await ok(ws.admin, 'PATCH', `/leads/${target.id}`, { revision: target.revision, qualification: { timing: 'Q1' } })
      assert.deepEqual(edited.qualification, { need: 'CRM', budget: '5L', decisionMaker: true, timing: 'Q1' })
      const cleared = await ok(ws.admin, 'PATCH', `/leads/${target.id}`, { revision: edited.revision, qualification: { budget: '', need: null } })
      assert.deepEqual(cleared.qualification, { need: null, budget: '', decisionMaker: true, timing: 'Q1' })
    })

    it('keeps omitted fields, clears emptied optional ones and refuses to clear required ones', async () => {
      const target = await newLead({ contactRole: 'Owner', website: 'example.com' })
      const edited = await ok(ws.admin, 'PATCH', `/leads/${target.id}`, { revision: target.revision, website: '' })
      assert.deepEqual([edited.contactRole, edited.website, edited.name], ['Owner', null, target.name])
      for (const body of [{ name: null }, { company: null }, { name: '' }, { priority: null }, { intentSignals: null }]) {
        const response = await h.api(ws.admin, 'PATCH', `/leads/${target.id}`, { revision: edited.revision, ...body })
        assert.equal(response.status, 400, `${JSON.stringify(body)} -> ${response.status}`)
      }
    })
  })

  describe('stage changes', () => {
    const answers = { need: 'CRM', fit: 'Good', authority: 'Owner', budget: 'unknown', timing: 'Q1', nextStep: 'Demo' }

    it('merges qualification answers and still requires the existing ones to be filled', async () => {
      const target = await newLead({ qualification: { ...answers, decisionProcess: 'Board' } })
      const blank = await move(target.id, { status: 'qualified', noFollowUpReason: 'r', qualification: { need: '' } })
      assert.equal(blank.status, 400)
      assert.deepEqual(Object.keys(blank.body.error.details.fields), ['qualification.need'])
      const moved = await move(target.id, { status: 'qualified', noFollowUpReason: 'r', qualification: { timing: 'Q2' } })
      assert.equal(moved.status, 200, moved.text)
      assert.deepEqual(moved.body.qualification, { ...answers, decisionProcess: 'Board', timing: 'Q2' })
    })

    it('keeps omitted proposal and negotiation values and clears the ones sent empty', async () => {
      const target = await newLead({ qualification: answers })
      const date = '2030-01-15T00:00:00.000Z'
      const step = async (body: Record<string, unknown>) => {
        const response = await move(target.id, body)
        assert.equal(response.status, 200, response.text)
        return response.body
      }
      const followUp = { type: 'call', title: 'chase', dueAt: inHours(h.clock, 48) }
      await step({ status: 'proposal', followUp, proposal: { summary: 'v1', decisionDate: date } })
      await step({ status: 'negotiation', negotiation: { objections: 'price', decisionDate: date, commitment: 'verbal' } })
      assert.deepEqual((await step({ status: 'proposal', proposal: { summary: 'v2' } })).proposal, { summary: 'v2', decisionDate: date })
      const kept = await step({ status: 'negotiation', negotiation: { objections: 'none' } })
      assert.deepEqual(kept.negotiation, { objections: 'none', decisionDate: date, commitment: 'verbal' })
      assert.equal((await step({ status: 'proposal', proposal: { summary: 'v3', decisionDate: null } })).proposal.decisionDate, null)
      const cleared = await step({ status: 'negotiation', negotiation: { objections: 'none', commitment: '' } })
      assert.deepEqual(cleared.negotiation, { objections: 'none', decisionDate: date, commitment: null })
      await step({ status: 'proposal' })
      const empty = await move(target.id, { status: 'negotiation', negotiation: { objections: 'none', decisionDate: null, commitment: '' } })
      assert.equal(empty.status, 400, 'a decision date or commitment is still required')
    })
  })

  describe('conversion approval', () => {
    const requested = async (client: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
      const target = await newLead({ assignedTo: sales.uid })
      assert.equal((await move(target.id, { status: 'won' })).status, 200)
      await ok(sales, 'POST', `/leads/${target.id}/convert/request`, { client, ...extra })
      return target
    }
    const approve = (id: string, body: Record<string, unknown>) => h.api(ws.admin, 'POST', `/leads/${id}/convert/decision`, { decision: 'approve', ...body })
    const clientDoc = async (id: string) => (await h.store.clients().doc(id).get()).data()!
    const proposal = () => ({ name: 'Billing Contact', address: '12 Road', assignedPM: ws.admin.uid, confirmedTotalValue: 5000, industry: 'Retail' })

    it('overrides one proposed value and keeps the rest', async () => {
      const target = await requested(proposal())
      const response = await approve(target.id, { client: { industry: 'Healthcare' } })
      assert.equal(response.status, 200, response.text)
      const client = await clientDoc(response.body.clientId)
      assert.deepEqual(
        [client.name, client.address, client.assignedPM, client.totalValue, client.industry],
        ['Billing Contact', '12 Road', ws.admin.uid, 5000, 'Healthcare'],
      )
    })

    it('clears optional values sent empty and refuses to clear required ones', async () => {
      const target = await requested(proposal())
      for (const client of [{ name: null }, { name: '' }, { email: null }, { industry: null }]) {
        assert.equal((await approve(target.id, { client })).status, 400, JSON.stringify(client))
      }
      const response = await approve(target.id, { client: { address: '', assignedPM: null, confirmedTotalValue: null } })
      assert.equal(response.status, 200, response.text)
      const client = await clientDoc(response.body.clientId)
      assert.deepEqual(['address' in client, 'assignedPM' in client, 'totalValue' in client, client.name], [false, false, false, 'Billing Contact'])
    })

    it('keeps a proposed Client link when omitted and drops it when sent as null', async () => {
      const existing = await h.store.clients().add({ workspaceId: ws.id, name: 'Existing', company: 'Existing Co' })
      const linked = await requested({ industry: 'Retail' }, { existingClientId: existing.id })
      assert.equal((await approve(linked.id, {})).body.clientId, existing.id)
      const fresh = await requested({ industry: 'Retail' }, { existingClientId: existing.id })
      const response = await approve(fresh.id, { existingClientId: null })
      assert.equal(response.status, 200, response.text)
      assert.notEqual(response.body.clientId, existing.id)
    })
  })
})
