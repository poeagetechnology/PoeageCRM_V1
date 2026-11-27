// Slice 2 gate: the first working sales journey through the real API.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { Timestamp } from 'firebase-admin/firestore'
import { Harness, inHours, leadInput, startHarness, TestUser } from './harness'

describe('first journey: intake to converted Client', () => {
  let h: Harness
  let ws: { id: string; admin: TestUser }
  let sales: TestUser
  let manager: TestUser
  let formId: string
  let signed: { id: string; signingSecret: string }

  before(async () => {
    h = await startHarness()
    ws = await h.createWorkspace('journey')
    sales = await h.createUser('sales_user', ws.id, 'sam')
    manager = await h.createUser('project_manager', ws.id, 'pat')
    const form = await h.api(ws.admin, 'POST', '/intake-forms', {
      name: 'Website', mode: 'public', source: 'website', allowedOrigins: ['https://www.example.com'],
      consentText: 'We may email you about your enquiry.',
    })
    assert.equal(form.status, 201, form.text)
    formId = form.body.id
    signed = (await h.api(ws.admin, 'POST', '/intake-forms', { name: 'CRM webhook', mode: 'signed', source: 'partner' })).body
    assert.ok(signed.signingSecret)
  })

  after(() => h.close())

  const leads = () => h.store.col(ws.id, 'leads').get()
  const submission = (overrides: Record<string, unknown> = {}) => ({
    name: 'Asha Rao', company: 'Rao Fabrication', email: 'asha@rao-fab.test', phone: '98765 43210',
    message: 'Please arrange a demo', requestType: 'demo', ...overrides,
  })
  const get = async (user: TestUser, id: string) => (await h.api(user, 'GET', `/leads/${id}`)).body
  const clientsFor = async (company: string) =>
    (await h.store.clients().where('workspaceId', '==', ws.id).where('company', '==', company).get()).docs

  it('creates exactly one lead for a redelivered website submission', async () => {
    const body = submission({ submissionId: 'sub-0001-abcdef', consent: { accepted: true } })
    const results = await Promise.all([1, 2, 3].map(() => h.api(null, 'POST', `/intake/forms/${formId}`, body)))
    for (const r of results) assert.equal(r.status, 202, r.text)
    await h.api(null, 'POST', `/intake/forms/${formId}`, body)
    const snap = await leads()
    assert.equal(snap.size, 1)
    const lead = snap.docs[0].data()
    assert.equal(lead.source, 'website')
    assert.equal(lead.assignedTo, null, 'stays in the queue until routed')
    assert.equal(lead.consent.email.status, 'granted')
    assert.deepEqual([...lead.intentSignals].sort(), ['demo_request', 'explicit_enquiry'])
    const events = await h.store.col(ws.id, 'leadJobs').where('kind', '==', 'event').get()
    assert.equal(events.docs.filter((d) => d.get('payload.event.type') === 'lead.created').length, 1)
  })

  it('de-duplicates identical submissions that have no submission ID', async () => {
    const body = submission({ email: 'second@rao-fab.test', phone: '9876500000', name: 'Second Person', company: 'Second Co' })
    await Promise.all([1, 2].map(() => h.api(null, 'POST', `/intake/forms/${formId}`, body)))
    assert.equal((await leads()).size, 2)
  })

  it('rejects abuse, protected fields, unknown origins and bad signatures', async () => {
    const before = (await leads()).size
    assert.equal((await h.api(null, 'POST', `/intake/forms/${formId}`, submission({ faxNumber: '123' }))).status, 202)
    for (const extra of [{ workspaceId: 'other' }, { assignedTo: sales.uid }, { status: 'won' }, { score: 100 }]) {
      assert.equal((await h.api(null, 'POST', `/intake/forms/${formId}`, submission(extra))).status, 400, JSON.stringify(extra))
    }
    const foreign = await h.api(null, 'POST', `/intake/forms/${formId}`, submission(), { Origin: 'https://evil.example' })
    assert.equal(foreign.status, 403)
    assert.equal((await h.api(null, 'POST', '/intake/forms/does-not-exist', submission())).status, 404)
    assert.equal((await h.api(null, 'POST', `/intake/forms/${formId}`, { name: 'x', company: 'y' })).status, 400)

    const raw = JSON.stringify(submission({ email: 'hook@partner.test', phone: '9000000001', company: 'Hooked', permissionNoticeAcknowledged: true }))
    const stamp = String(Math.floor(Date.now() / 1000))
    const sign = (secret: string, at: string) => createHmac('sha256', secret).update(`${at}.${raw}`).digest('hex')
    const bad = await h.api(null, 'POST', `/intake/forms/${signed.id}`, raw, { 'X-Poeage-Timestamp': stamp, 'X-Poeage-Signature': sign('wrong', stamp) })
    assert.equal(bad.status, 401)
    const stale = String(Number(stamp) - 3600)
    const expired = await h.api(null, 'POST', `/intake/forms/${signed.id}`, raw, { 'X-Poeage-Timestamp': stale, 'X-Poeage-Signature': sign(signed.signingSecret, stale) })
    assert.equal(expired.status, 401)
    assert.equal((await leads()).size, before)
    const good = await h.api(null, 'POST', `/intake/forms/${signed.id}`, raw, { 'X-Poeage-Timestamp': stamp, 'X-Poeage-Signature': sign(signed.signingSecret, stamp) })
    assert.equal(good.status, 202, good.text)
    assert.equal((await leads()).size, before + 1)
  })

  it('lets a CORS preflight through only for origins the form lists', async () => {
    const preflight = (origin: string) => fetch(`${h.url}/intake/forms/${formId}`, {
      method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    })
    assert.equal((await preflight('https://www.example.com')).headers.get('access-control-allow-origin'), 'https://www.example.com')
    assert.equal((await preflight('https://evil.example')).headers.get('access-control-allow-origin'), null)
  })

  it('walks a lead from the queue to a converted Client', async () => {
    const found = await h.api(sales, 'GET', '/leads?owner=unassigned&search=asha@rao-fab.test')
    assert.equal(found.body.items.length, 1, found.text)
    const id = found.body.items[0].id
    let lead = (await h.api(sales, 'POST', `/leads/${id}/claim`)).body
    assert.equal(lead.assignedTo, sales.uid)

    // Contacted needs a recorded attempt and a next step.
    const missing = await h.api(sales, 'POST', `/leads/${id}/status`, { revision: lead.revision, status: 'contacted' })
    assert.equal(missing.status, 400)
    assert.ok(missing.body.error.details.fields.contactAttempt)
    const skip = await h.api(sales, 'POST', `/leads/${id}/status`, { revision: lead.revision, status: 'qualified' })
    assert.equal(skip.status, 403, 'forward skips need permission')

    // A note is not contact; an unanswered outbound call is the first response.
    lead = (await h.api(sales, 'POST', `/leads/${id}/activities`, { type: 'note', summary: 'Looked up website' })).body
    assert.equal(lead.lastContactedAt, null)
    assert.equal(lead.firstResponseAt, null)
    lead = (await h.api(sales, 'POST', `/leads/${id}/activities`, { type: 'call', summary: 'Called, no answer', outcome: 'no_answer' })).body
    assert.ok(lead.firstResponseAt)
    assert.ok(lead.lastContactedAt)
    assert.equal(lead.lastAnsweredCallAt, null)

    // Follow-ups: the next one is always the earliest pending item.
    const later = (await h.api(sales, 'POST', `/leads/${id}/follow-ups`, { type: 'meeting', title: 'Demo', dueAt: inHours(h.clock, 72) })).body
    const sooner = (await h.api(sales, 'POST', `/leads/${id}/follow-ups`, { type: 'call', title: 'Call again', dueAt: inHours(h.clock, 24) })).body
    lead = await get(sales, id)
    assert.equal(lead.nextFollowUpAt, sooner.dueAt)
    assert.equal(lead.primaryFollowUpId, sooner.id)

    await h.api(sales, 'PATCH', `/follow-ups/${sooner.id}`, { action: 'reschedule', dueAt: inHours(h.clock, 96) })
    lead = await get(sales, id)
    assert.equal(lead.primaryFollowUpId, later.id)
    const noOutcome = await h.api(sales, 'PATCH', `/follow-ups/${later.id}`, { action: 'complete' })
    assert.equal(noOutcome.status, 400)
    const done = await h.api(sales, 'PATCH', `/follow-ups/${later.id}`, { action: 'complete', outcome: 'Demo held' })
    assert.equal(done.status, 200, done.text)
    lead = await get(sales, id)
    assert.equal(lead.primaryFollowUpId, sooner.id)

    const move = async (body: Record<string, unknown>, expected = 200) => {
      const response = await h.api(sales, 'POST', `/leads/${id}/status`, { revision: lead.revision, ...body })
      assert.equal(response.status, expected, response.text)
      if (expected === 200) lead = response.body
      return response
    }
    await move({ status: 'contacted' })
    const unqualified = await move({ status: 'qualified', qualification: { need: 'unknown' } }, 400)
    assert.ok(unqualified.body.error.details.fields['qualification.need'])
    await move({ status: 'qualified', qualification: { need: 'CRM', fit: 'Good', authority: 'Owner', budget: 'unknown', timing: 'Q1', nextStep: 'Proposal' } })
    await move({ status: 'proposal' }, 400)
    await move({ status: 'proposal', proposal: { summary: 'Annual plan quote' } })
    await move({ status: 'negotiation', negotiation: { objections: 'none', commitment: 'Verbal yes' } })

    const stale = await h.api(sales, 'POST', `/leads/${id}/status`, { revision: lead.revision - 1, status: 'won' })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.error.code, 'REVISION_CONFLICT')
    await move({ status: 'won' })
    assert.equal(lead.convertedClientId, null, 'Won records agreement only')
    assert.deepEqual(lead.allowedStatuses, [])

    // Sales users request; they cannot convert.
    assert.equal((await h.api(sales, 'POST', `/leads/${id}/convert`, {})).status, 403)
    const requested = await h.api(sales, 'POST', `/leads/${id}/convert/request`, { note: 'Ready to onboard' })
    assert.equal(requested.body.conversionState, 'requested', requested.text)
    assert.equal((await clientsFor('Rao Fabrication')).length, 0)
    assert.equal((await h.api(sales, 'POST', `/leads/${id}/convert/decision`, { decision: 'approve' })).status, 403)

    // The website enquiry carried no industry, and one is never invented.
    const incomplete = await h.api(ws.admin, 'POST', `/leads/${id}/convert/decision`, { decision: 'approve' })
    assert.equal(incomplete.status, 400, incomplete.text)
    assert.deepEqual(Object.keys(incomplete.body.error.details.fields), ['client.industry'])
    assert.equal((await clientsFor('Rao Fabrication')).length, 0)

    const approved = await h.api(ws.admin, 'POST', `/leads/${id}/convert/decision`, { decision: 'approve', client: { industry: 'Manufacturing' } })
    assert.equal(approved.status, 200, approved.text)
    const clients = await clientsFor('Rao Fabrication')
    assert.equal(clients.length, 1)
    const client = clients[0].data()
    assert.equal(approved.body.clientId, clients[0].id)
    for (const field of ['name', 'company', 'email', 'phone', 'industry']) assert.ok(client[field], field)
    assert.equal(client.industry, 'Manufacturing')
    assert.equal(client.status, 'active')
    assert.equal(client.onboardingStage, 'onboarded')
    assert.ok(client.createdAt instanceof Timestamp)
    assert.equal('totalValue' in client, false)
    assert.equal('assignedPM' in client, false)

    const retry = await h.api(ws.admin, 'POST', `/leads/${id}/convert`, {})
    assert.equal(retry.body.alreadyConverted, true)
    assert.equal(retry.body.clientId, clients[0].id)
    const final = await get(sales, id)
    assert.equal(final.conversionState, 'converted')
    assert.equal(final.convertedClientId, clients[0].id)
    assert.equal(final.nextFollowUpAt, null)

    const timeline = await h.api(sales, 'GET', `/leads/${id}/activities?pageSize=100`)
    const types = timeline.body.items.map((a: any) => a.type)
    for (const type of ['created', 'intake', 'claimed', 'call', 'note', 'stage_changed', 'follow_up_completed', 'conversion_requested', 'converted']) {
      assert.ok(types.includes(type), `timeline is missing ${type}`)
    }
    const stageChange = timeline.body.items.find((a: any) => a.type === 'stage_changed' && a.payload.to === 'qualified')
    assert.equal(stageChange.payload.from, 'contacted')
    assert.equal(stageChange.actor.id, sales.uid)
  })

  it('never invents missing Client details and can link an existing Client', async () => {
    const created = (await h.api(ws.admin, 'POST', '/leads', { name: 'No Email', company: 'Sparse Ltd' })).body.lead
    const incomplete = await h.api(ws.admin, 'POST', `/leads/${created.id}/convert`, { markWon: true })
    assert.equal(incomplete.status, 400, incomplete.text)
    assert.deepEqual(Object.keys(incomplete.body.error.details.fields).sort(), ['client.email', 'client.industry', 'client.phone'])
    assert.equal((await clientsFor('Sparse Ltd')).length, 0)
    assert.equal((await get(ws.admin, created.id)).status, 'new', 'a failed combined conversion changes nothing')

    const other = await h.createWorkspace('other-clients')
    const foreignRef = await h.store.clients().add({ workspaceId: other.id, name: 'f', company: 'f' })
    const foreign = await h.api(ws.admin, 'POST', `/leads/${created.id}/convert`, { markWon: true, existingClientId: foreignRef.id })
    assert.equal(foreign.status, 404)

    const existingRef = await h.store.clients().add({ workspaceId: ws.id, name: 'Existing', company: 'Existing Co' })
    const linked = await h.api(ws.admin, 'POST', `/leads/${created.id}/convert`, { markWon: true, existingClientId: existingRef.id })
    assert.equal(linked.status, 200, linked.text)
    assert.equal(linked.body.linkedExisting, true)
    assert.equal((await existingRef.get()).get('company'), 'Existing Co', 'existing Client is not altered')
  })

  it('requires a grant before a project manager can convert, and validates the delivery owner', async () => {
    const lead = (await h.api(manager, 'POST', '/leads', leadInput())).body.lead
    assert.equal((await h.api(manager, 'POST', `/leads/${lead.id}/convert`, { markWon: true })).status, 403)
    const settings = (await h.api(ws.admin, 'GET', '/settings')).body
    await h.api(ws.admin, 'PATCH', '/settings', {
      revision: settings.revision, changes: { access: { grants: { [manager.uid]: [{ permission: 'lead.convert', scope: 'team' }] } } },
    })
    const badPm = await h.api(manager, 'POST', `/leads/${lead.id}/convert`, { markWon: true, client: { assignedPM: sales.uid } })
    assert.equal(badPm.status, 400)
    const ok = await h.api(manager, 'POST', `/leads/${lead.id}/convert`, { markWon: true, client: { assignedPM: manager.uid, confirmedTotalValue: 5000 } })
    assert.equal(ok.status, 200, ok.text)
    const client = (await h.store.clients().doc(ok.body.clientId).get()).data()!
    assert.equal(client.assignedPM, manager.uid)
    assert.equal(client.totalValue, 5000)
  })

  it('creates one Client, one conversion event and one onboarding task under concurrency', async () => {
    const settings = (await h.api(ws.admin, 'GET', '/settings')).body
    await h.api(ws.admin, 'PATCH', '/settings', { revision: settings.revision, changes: { conversion: { createOnboardingTask: true } } })
    const input = leadInput({ company: 'Race Industries' })
    const lead = (await h.api(ws.admin, 'POST', '/leads', input)).body.lead
    const attempts = await Promise.all(Array.from({ length: 6 }, () =>
      h.api(ws.admin, 'POST', `/leads/${lead.id}/convert`, { markWon: true })))
    for (const attempt of attempts) assert.equal(attempt.status, 200, attempt.text)
    assert.equal(new Set(attempts.map((a) => a.body.clientId)).size, 1)
    assert.equal(attempts.filter((a) => !a.body.alreadyConverted).length, 1)
    assert.equal((await clientsFor('Race Industries')).length, 1)
    const activities = await h.store.col(ws.id, 'leadActivities').where('leadId', '==', lead.id).where('type', '==', 'converted').get()
    assert.equal(activities.size, 1)
    const events = await h.store.col(ws.id, 'leadJobs').where('kind', '==', 'event').get()
    assert.equal(events.docs.filter((d) => d.get('payload.event.type') === 'lead.converted' && d.get('payload.event.leadId') === lead.id).length, 1)
    const onboarding = await h.store.col(ws.id, 'leadFollowUps').where('leadId', '==', lead.id).where('type', '==', 'onboarding').get()
    assert.equal(onboarding.size, 1)
  })

  it('replays an Idempotency-Key and rejects its reuse for a different request', async () => {
    const input = leadInput()
    const key = 'idem-create-0001'
    const first = await h.api(ws.admin, 'POST', '/leads', input, { 'Idempotency-Key': key })
    const second = await h.api(ws.admin, 'POST', '/leads', input, { 'Idempotency-Key': key })
    assert.equal(first.status, 201)
    assert.equal(second.status, 201, second.text)
    assert.equal(first.body.lead.id, second.body.lead.id)
    const reused = await h.api(ws.admin, 'POST', '/leads', leadInput(), { 'Idempotency-Key': key })
    assert.equal(reused.status, 409)
    assert.equal(reused.body.error.code, 'IDEMPOTENCY_CONFLICT')
  })

  it('requires a loss reason and keeps loss history through a reopen', async () => {
    const lead = (await h.api(sales, 'POST', '/leads', leadInput())).body.lead
    await h.api(sales, 'POST', `/leads/${lead.id}/follow-ups`, { type: 'call', title: 'Chase', dueAt: inHours(h.clock, 5) })
    let current = await get(sales, lead.id)
    const noReason = await h.api(sales, 'POST', `/leads/${lead.id}/status`, { revision: current.revision, status: 'lost' })
    assert.equal(noReason.status, 400)
    current = (await h.api(sales, 'POST', `/leads/${lead.id}/status`, { revision: current.revision, status: 'lost', lossReason: 'budget' })).body
    assert.equal(current.status, 'lost')
    assert.equal(current.nextFollowUpAt, null, 'closing cancels pending follow-ups')
    const direct = await h.api(sales, 'POST', `/leads/${lead.id}/status`, { revision: current.revision, status: 'contacted' })
    assert.equal(direct.status, 409)
    const reopened = await h.api(sales, 'POST', `/leads/${lead.id}/reopen`,
      { revision: current.revision, status: 'nurture', reason: 'Budget approved next quarter', noFollowUpReason: 'Waiting for their budget cycle' })
    assert.equal(reopened.status, 200, reopened.text)
    assert.equal(reopened.body.lossReason, null)
    const timeline = (await h.api(sales, 'GET', `/leads/${lead.id}/activities?pageSize=100`)).body.items
    assert.ok(timeline.some((a: any) => a.type === 'stage_changed' && a.payload.lossReason === 'budget'))
    assert.ok(timeline.some((a: any) => a.type === 'reopened' && a.payload.previousLossReason === 'budget'))
  })

  it('keeps an opt-out attached to the contact across new records', async () => {
    const email = 'optout@person.test'
    const first = (await h.api(ws.admin, 'POST', '/leads', leadInput({ email }))).body.lead
    const out = await h.api(ws.admin, 'POST', `/leads/${first.id}/consent`, { revision: first.revision, channel: 'email', status: 'opted_out', source: 'phone call' })
    assert.equal(out.status, 200, out.text)
    const back = await h.api(ws.admin, 'POST', `/leads/${first.id}/consent`, { revision: out.body.revision, channel: 'email', status: 'granted', source: 'x' })
    assert.equal(back.body.error.code, 'SUPPRESSED')
    const second = await h.api(ws.admin, 'POST', '/leads', leadInput({ email, acknowledgeDuplicates: true }))
    assert.equal(second.body.lead.consent.email.status, 'opted_out')
    const suppression = await h.store.col(ws.id, 'leadSuppression').get()
    assert.equal(JSON.stringify(suppression.docs.map((d) => d.data())).includes(email), false, 'only a hash is stored')
  })

  it('archives out of active queues and restores', async () => {
    const lead = (await h.api(sales, 'POST', '/leads', leadInput())).body.lead
    const archived = await h.api(sales, 'POST', `/leads/${lead.id}/archive`, { revision: lead.revision, reason: 'Test' })
    assert.equal(archived.status, 403, 'sales users cannot archive')
    const byAdmin = (await h.api(ws.admin, 'POST', `/leads/${lead.id}/archive`, { revision: lead.revision, reason: 'Duplicate entry' })).body
    assert.equal(byAdmin.archived, true)
    const active = await h.api(ws.admin, 'GET', '/leads?pageSize=100')
    assert.ok(!active.body.items.some((l: any) => l.id === lead.id))
    const inArchive = await h.api(ws.admin, 'GET', '/leads?archived=true&pageSize=100')
    assert.ok(inArchive.body.items.some((l: any) => l.id === lead.id))
    const blocked = await h.api(sales, 'POST', `/leads/${lead.id}/activities`, { type: 'note', summary: 'x' })
    assert.equal(blocked.status, 409)
    const restored = await h.api(ws.admin, 'POST', `/leads/${lead.id}/restore`, { revision: byAdmin.revision })
    assert.equal(restored.body.archived, false)
  })
})
