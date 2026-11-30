// Browser journey through the real web app, API and worker on the local emulators:
// capture to the converted Client in the existing CRM, and manual claim on its own.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { after, before, describe, it, TestContext } from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { Auth, getAuth } from 'firebase-admin/auth'
import { Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { Browser } from './support/browser'
import { API, APP, AUTH_HOST, BACKEND, FIRESTORE_HOST, PROJECT, Stack, startStack } from './support/stack'

const PASSWORD = 'emulator-only-password'
const ARTIFACTS = path.join(BACKEND, 'dist-test', 'e2e-artifacts')

interface User { uid: string; email: string; name: string }

describe('browser: lead journey on the Firebase emulators', () => {
  let stack: Stack
  let browser: Browser
  let db: Firestore
  let auth: Auth

  before(async () => {
    stack = await startStack()
    browser = await Browser.launch()

    // Confirm the web app's targets in the running page, before any record exists.
    await browser.goto(`${APP}/signin`)
    await signInFormReady()
    const web = await browser.run(`(async () => {
      const firebase = await import('/src/lib/firebase.ts')
      const api = await import('/src/lib/api.ts')
      const emulator = firebase.auth.emulatorConfig
      return {
        projectId: firebase.auth.app.options.projectId,
        auth: emulator ? emulator.host + ':' + emulator.port : null,
        firestore: firebase.db._settings.host,
        api: api.API_BASE,
      }
    })()`)
    assert.deepEqual(web, { projectId: PROJECT, auth: AUTH_HOST, firestore: FIRESTORE_HOST, api: API })
    console.log(`# verified targets before fixtures: ${JSON.stringify({ ...stack.targets, web })}`)

    const app = initializeApp({ projectId: PROJECT })
    db = getFirestore(app)
    auth = getAuth(app)
  }, { timeout: 180_000 })

  after(async () => {
    await browser?.close()
    stack?.stop()
  })

  // ─── Helpers ────────────────────────────────────────────

  function signInFormReady() {
    return browser.until(
      `document.querySelector('input[type=email]') && document.querySelector('input[type=password]') && document.querySelector('form button[type=submit]')`,
      'the sign-in form', 90_000,
    )
  }

  async function signIn(user: User) {
    if (await browser.run(`Boolean(document.querySelector('button[title="Sign out"]'))`)) {
      await browser.run(`document.querySelector('button[title="Sign out"]').click()`)
      await browser.until(`location.pathname === '/signin'`, 'sign-out')
    } else {
      await browser.goto(`${APP}/signin`)
    }
    await signInFormReady()
    await browser.run(`__set(document.querySelector('input[type=email]'), ${JSON.stringify(user.email)});
      __set(document.querySelector('input[type=password]'), ${JSON.stringify(PASSWORD)});
      document.querySelector('form').requestSubmit()`)
    await browser.until(`location.pathname === '/dashboard'`, `${user.name} to reach the dashboard`)
    // The lead menu appears once the API has accepted the emulator session.
    await browser.see('Lead Dashboard')
  }

  async function createWorkspace(label: string) {
    const id = `ws-${label}-${randomUUID().slice(0, 8)}`
    await db.doc(`workspaces/${id}`).set({ name: label, ownerId: id, planId: 'starter', subscriptionStatus: 'active', createdAt: Timestamp.now() })
    const user = async (role: string, name: string): Promise<User> => {
      const email = `${role}-${randomUUID().slice(0, 8)}@e2e.test`
      const { uid } = await auth.createUser({ email, password: PASSWORD, displayName: name, emailVerified: true })
      await db.doc(`workspaces/${id}/members/${uid}`).set({ userId: uid, role, joinedAt: Timestamp.now() })
      await db.doc(`users/${uid}`).set({ uid, email, displayName: name, workspaceId: id, role, createdAt: Timestamp.now() })
      return { uid, email, name }
    }
    return { id, admin: await user('admin', 'Anita Admin'), sales: await user('sales_user', 'Sam Sales') }
  }

  const documents = async (workspace: string, collection: string, field?: string, value?: string) => {
    let query: FirebaseFirestore.Query = db.collection(`workspaces/${workspace}/${collection}`)
    if (field) query = query.where(field, '==', value)
    return (await query.get()).docs.map((d) => ({ id: d.id, ...d.data() }) as any)
  }

  async function eventually<T>(what: string, probe: () => Promise<T | false | null | undefined>): Promise<T> {
    for (let i = 0; i < 150; i++) {
      const result = await probe()
      if (result) return result
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error(`Timed out waiting for ${what}.\n${stack.logs()}`)
  }

  /** The worker has finished everything that is due now. */
  const workerIdle = (workspace: string) => eventually('the worker to finish', async () =>
    (await documents(workspace, 'leadJobs')).every((j) => j.state === 'done' || (j.state === 'pending' && j.dueAt.toMillis() > Date.now())))

  /** A website visitor's browser posting the enquiry to the form's public address. */
  async function submitEnquiry(endpoint: string, body: Record<string, unknown>) {
    const status = await browser.run<number>(`fetch(${JSON.stringify(endpoint)}, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))},
    }).then((r) => r.status)`)
    assert.equal(status, 202)
  }

  /** Runs steps in order; after the first failure the rest are skipped, not misreported. */
  function sequence() {
    let failed: string | null = null
    return (name: string, work: () => Promise<void>) => {
      it(name, { timeout: 120_000 }, async (t: TestContext) => {
        if (failed) return t.skip(`not run: "${failed}" failed first`)
        try {
          await work()
        } catch (error) {
          failed = name
          const file = path.join(ARTIFACTS, `${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.png`)
          await browser.screenshot(file).catch(() => undefined)
          console.log(`# first failure screenshot: ${file}`)
          console.log(`# recent API calls: ${browser.requests.slice(-12).join(' ; ')}`)
          console.log(`# page errors: ${browser.pageErrors.slice(-5).join(' ; ') || 'none'}`)
          throw error
        }
      })
    }
  }

  // ─── Automatic assignment journey ───────────────────────

  describe('capture, automatic assignment and conversion', () => {
    const step = sequence()
    const ruleRow = `[...document.querySelectorAll('li')].find((l) => l.innerText.includes('New web enquiry'))`
    const rulePath = () => `workspaces/${ws.id}/leadAutomationRules/starter-website_enquiry`
    let ws: Awaited<ReturnType<typeof createWorkspace>>
    let endpoint: string
    let leadId: string
    let clientId: string

    before(async () => { ws = await createWorkspace('journey') })

    step('admin sets the default owner and creates the website form', async () => {
      await signIn(ws.admin)
      await browser.open('/leads/settings')
      await browser.click('Access & assignment')
      const section = `[...document.querySelectorAll('form')].find((f) => f.querySelector('h2')?.innerText.trim() === 'Assignment')`
      await browser.fill('Routing used by', 'default_owner', section)
      await browser.fill('Default owner', ws.sales.uid, section)
      await browser.click('Save', section)
      await browser.see('Assignment saved')
      await browser.click('Sources & intake')
      await browser.fill('Form name', 'Website')
      await browser.fill('Allowed website origins', APP)
      await browser.click('Create form')
      await browser.see('POST http://localhost')
      endpoint = (await browser.run<string>(`[...document.querySelectorAll('code')].map((c) => c.innerText).find((t) => t.startsWith('POST '))`)).slice(5)
      assert.ok(endpoint.startsWith(`${API}/intake/forms/`), endpoint)
    })

    step('admin installs, enables, pauses, resumes, edits and disables the website rule', async () => {
      await browser.open('/automations')
      await browser.click('Install starters')
      await browser.see('New web enquiry')
      const saved = async () => (await db.doc(rulePath()).get()).data()!
      const definition = (r: any) => ({ trigger: r.trigger, conditions: r.conditions, actions: r.actions, limits: r.limits })
      const original = definition(await saved())
      assert.equal(original.trigger, 'lead.created')
      const expectRule = async (label: string, enabled: boolean, paused: boolean) => {
        await browser.see(label, ruleRow)
        const rule = await saved()
        assert.deepEqual([rule.enabled, rule.paused], [enabled, paused], label)
        assert.deepEqual(definition(rule), original, `definition changed after "${label}"`)
      }
      const toggle = async (action: 'Enable' | 'Disable') => {
        await browser.click(action, ruleRow)
        await browser.click(action)
        await browser.dialogClosed()
      }
      await toggle('Enable')
      await expectRule('Enabled', true, false)
      await browser.click('Pause', ruleRow)
      await expectRule('Paused', true, true)
      await browser.click('Resume', ruleRow)
      await expectRule('Enabled', true, false)
      await browser.click('Edit', ruleRow)
      await browser.fill('Name', 'New web enquiry (edited)')
      await browser.click('Save rule')
      await browser.dialogClosed()
      await browser.see('New web enquiry (edited)', ruleRow)
      await expectRule('Enabled', true, false)
      await toggle('Disable')
      await expectRule('Disabled', false, false)
      await toggle('Enable')
      await expectRule('Enabled', true, false)
      assert.equal(browser.requests.filter((r) => r.startsWith('PATCH /automations/') && !r.endsWith(' 200')).length, 0)
    })

    step('a website enquiry is captured, assigned, given a follow-up and notified', async () => {
      await submitEnquiry(endpoint, {
        name: 'Asha Rao', company: 'Rao Fabrication', email: 'asha@rao.test', phone: '9876543210',
        message: 'Please arrange a demo', requestType: 'demo', submissionId: 'e2e-journey-0001',
      })
      const captured = await eventually('the lead', async () => (await documents(ws.id, 'leads'))[0])
      leadId = captured.id
      const run = await eventually('the automation run', async () =>
        (await documents(ws.id, 'leadAutomationRuns', 'leadId', leadId)).find((r) => r.status !== 'pending'))
      assert.equal(run.status, 'success', JSON.stringify(run.actions))
      assert.deepEqual(run.actions.map((a: any) => `${a.type}:${a.status}`),
        ['assign_owner:success', 'create_follow_up:success', 'notify:success'])
      assert.equal((await db.doc(`workspaces/${ws.id}/leads/${leadId}`).get()).get('assignedTo'), ws.sales.uid)
      assert.deepEqual((await documents(ws.id, 'leadFollowUps', 'leadId', leadId)).map((f) => [f.type, f.ownerId, f.status]),
        [['first_response', ws.sales.uid, 'pending']])
      await workerIdle(ws.id)
      const notices = (await documents(ws.id, 'leadNotifications', 'leadId', leadId)).filter((n) => n.title === 'New website enquiry')
      assert.deepEqual(notices.map((n) => n.userId), [ws.sales.uid])
    })

    step('replaying the worker jobs repeats no completed effect', async () => {
      const count = async () => Promise.all(['leadAutomationRuns', 'leadFollowUps', 'leadNotifications', 'leadActivities']
        .map(async (name) => (await documents(ws.id, name, 'leadId', leadId)).length))
      const before_ = await count()
      const [run] = await documents(ws.id, 'leadAutomationRuns', 'leadId', leadId)
      // As after a crash that lost the record of completion: both jobs and the run are due again.
      await db.doc(`workspaces/${ws.id}/leadAutomationRuns/${run.id}`).update({
        status: 'retrying', actions: run.actions.map((a: any) => ({ ...a, status: 'pending' })),
      })
      for (const job of [`event-created-${leadId}`, `run-${run.id}`]) {
        await db.doc(`workspaces/${ws.id}/leadJobs/${job}`).update({ state: 'pending', attempts: 0 })
      }
      await eventually('the replayed run', async () => (await documents(ws.id, 'leadAutomationRuns', 'leadId', leadId))[0].status === 'success')
      await workerIdle(ws.id)
      assert.deepEqual(await count(), before_)
    })

    step('the assigned owner sees the notification, owner and follow-up', async () => {
      await signIn(ws.sales)
      await browser.open('/notifications')
      await browser.see('New website enquiry')
      await browser.open(`/leads/${leadId}`)
      await browser.see('Respond to website enquiry')
      await browser.until(`/Owner:\\s*Sam Sales/.test(document.querySelector('main').innerText)`, 'the owner name')
      assert.equal(await browser.run(`Boolean(__button(document.body, 'Claim'))`), false, 'already assigned: nothing to claim')
    })

    step('logs contact and completes the follow-up', async () => {
      await browser.click('Log activity / note')
      await browser.fill('Outcome', 'answered')
      await browser.fill('Summary', 'Spoke with Asha')
      await browser.click('Log')
      await browser.dialogClosed()
      await browser.click('Complete')
      await browser.fill('Outcome', 'First response made')
      await browser.click('Save')
      await browser.dialogClosed()
      await browser.click('Follow-ups')
      await browser.see('First response made')
      assert.deepEqual((await documents(ws.id, 'leadFollowUps', 'leadId', leadId)).map((f) => f.status), ['completed'])
    })

    step('moves the lead to Won', async () => {
      const move = async (status: string, fields: Record<string, string> = {}) => {
        await browser.click('Change stage / mark lost')
        await browser.fill('New stage', status)
        for (const [label, value] of Object.entries(fields)) await browser.fill(label, value)
        await browser.click('Confirm')
        await browser.dialogClosed()
        assert.equal((await db.doc(`workspaces/${ws.id}/leads/${leadId}`).get()).get('status'), status)
      }
      await move('contacted', { 'Reason for no follow-up': 'Waiting for their reply' })
      await move('qualified', {
        Need: 'CRM', Fit: 'Good', Authority: 'Owner', Budget: 'unknown', 'Decision process': 'Owner decides', Timing: 'Q1',
        'Agreed next step': 'Proposal', 'Reason for no follow-up': 'Proposal next',
      })
      await move('proposal', { 'Offer shared': 'Annual plan', 'Follow-up title': 'Chase the proposal' })
      await move('negotiation', { Objections: 'none', Commitment: 'Verbal yes' })
      await move('won')
    })

    step('the owner requests conversion with proposed Client details', async () => {
      await browser.click('Request conversion')
      await browser.fill('Industry', 'Manufacturing')
      await browser.fill('Address', '12 Foundry Road')
      await browser.click('Send request')
      await browser.dialogClosed()
      await browser.see('Conversion approval is pending')
      assert.equal((await documents(ws.id, 'leads'))[0].conversionState, 'requested')
    })

    step('the admin approves, changing one value and keeping the others', async () => {
      await workerIdle(ws.id)
      await signIn(ws.admin)
      await browser.open('/notifications')
      const notice = `[...document.querySelectorAll('li')].find((l) => l.innerText.includes('Conversion approval needed'))`
      await browser.click('Open', notice)
      await browser.click('Convert to Client')
      await browser.see('Create a new Client')
      assert.equal(await browser.value('Industry'), 'Manufacturing')
      assert.equal(await browser.value('Address'), '12 Foundry Road')
      await browser.fill('Name', 'Asha R. Rao')
      await browser.click('Confirm conversion')
      await browser.dialogClosed()
      await browser.see('Related Client')
      assert.ok(browser.requests.includes(`POST /leads/${leadId}/convert/decision 200`), 'approval goes through the decision endpoint')
      const lead = (await db.doc(`workspaces/${ws.id}/leads/${leadId}`).get()).data()!
      clientId = lead.convertedClientId
      assert.equal(lead.conversionState, 'converted')
      const clients = await db.collection('clients').where('workspaceId', '==', ws.id).get()
      assert.deepEqual(clients.docs.map((d) => d.id), [clientId])
      const client = clients.docs[0].data()
      assert.deepEqual(
        [client.name, client.company, client.email, client.phone, client.industry, client.address],
        ['Asha R. Rao', 'Rao Fabrication', 'asha@rao.test', '9876543210', 'Manufacturing', '12 Foundry Road'],
      )
    })

    step('opens the converted Client in the existing CRM', async () => {
      await browser.click('Related Client')
      await browser.click('Open the Client record')
      await browser.until(`location.pathname === ${JSON.stringify(`/clients/${clientId}`)}`, 'the Client route')
      await browser.see('Client Information')
      assert.equal(await browser.run('location.pathname'), `/clients/${clientId}`)
      assert.equal(await browser.run(`document.querySelector('main h1').innerText.trim()`), 'Asha R. Rao')
      for (const value of ['Rao Fabrication', 'asha@rao.test', '9876543210', 'Manufacturing', '12 Foundry Road']) {
        await browser.see(value, `document.querySelector('main')`)
      }
      console.log(`# converted Client ${clientId} opened at /clients/${clientId}`)
      await browser.screenshot(path.join(ARTIFACTS, 'converted-client.png'))
    })
  })

  // ─── Manual claim, with no automation involved ──────────

  describe('manual claim from the unassigned queue', () => {
    const step = sequence()

    step('a sales user claims a captured lead', async () => {
      const ws = await createWorkspace('claim')
      const signedIn = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: ws.admin.email, password: PASSWORD, returnSecureToken: true }),
      }).then((r) => r.json() as Promise<{ idToken: string }>)
      const form = await fetch(`${API}/intake-forms`, {
        method: 'POST', headers: { Authorization: `Bearer ${signedIn.idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Website', mode: 'public', source: 'website', allowedOrigins: [APP] }),
      }).then((r) => r.json() as Promise<{ endpoint: string }>)
      await submitEnquiry(form.endpoint, { name: 'Vik Shah', company: 'Queue Traders', email: 'vik@queue.test' })
      const lead = await eventually('the lead', async () => (await documents(ws.id, 'leads'))[0])
      await workerIdle(ws.id)
      assert.equal(lead.assignedTo, null)
      assert.equal((await documents(ws.id, 'leadAutomationRuns')).length, 0)

      await signIn(ws.sales)
      await browser.open(`/leads/${lead.id}`)
      await browser.click('Claim')
      await browser.until(`/Owner:\\s*Sam Sales/.test(document.querySelector('main').innerText)`, 'the owner name')
      assert.equal((await db.doc(`workspaces/${ws.id}/leads/${lead.id}`).get()).get('assignedTo'), ws.sales.uid)
    })
  })
})
