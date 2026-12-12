// Slice 1 gate: direct browser access to Firestore cannot reach another
// workspace's records or any API-owned collection.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, setDoc, Timestamp, updateDoc, where,
} from 'firebase/firestore'
import { COLLECTIONS, GLOBAL_COLLECTIONS } from '../../src/data/store'

const A = 'rules-ws-a'
const B = 'rules-ws-b'

describe('Firestore security rules', () => {
  let env: RulesTestEnvironment

  before(async () => {
    const [host, port] = process.env.FIRESTORE_EMULATOR_HOST!.split(':')
    env = await initializeTestEnvironment({
      // The emulator runs in single-project mode. Suites run one at a time, so
      // clearing between rules tests cannot disturb another suite.
      projectId: 'demo-poeagecrm',
      firestore: { host, port: Number(port), rules: readFileSync(resolve(process.cwd(), '../firestore.rules'), 'utf8') },
    })
  })

  after(() => env.cleanup())

  beforeEach(async () => {
    await env.clearFirestore()
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      for (const [ws, members] of [
        [A, { adminA: 'admin', salesA: 'sales_user', devA: 'developer', gone: 'sales_user' }],
        [B, { adminB: 'admin' }],
      ] as const) {
        await setDoc(doc(db, 'workspaces', ws), { name: ws, ownerId: ws === A ? 'adminA' : 'adminB' })
        for (const [uid, role] of Object.entries(members)) {
          await setDoc(doc(db, 'workspaces', ws, 'members', uid), { userId: uid, role, ...(uid === 'gone' ? { disabled: true } : {}) })
        }
        for (const name of COLLECTIONS) {
          await setDoc(doc(db, 'workspaces', ws, name, 'record'), { workspaceId: ws, leadId: 'record', userId: 'salesA' })
        }
        await setDoc(doc(db, 'clients', `client-${ws}`), { workspaceId: ws, name: 'x' })
        await setDoc(doc(db, 'invoices', `invoice-${ws}`), { workspaceId: ws })
      }
      for (const name of GLOBAL_COLLECTIONS) await setDoc(doc(db, name, 'record'), { workspaceId: A, secret: 's' })
    })
  })

  const as = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: true }).firestore()

  it('denies every browser read and write of API-owned collections, even to the workspace admin', async () => {
    const db = as('adminA')
    for (const name of COLLECTIONS) {
      await assertFails(getDoc(doc(db, 'workspaces', A, name, 'record')))
      await assertFails(getDocs(collection(db, 'workspaces', A, name)))
      await assertFails(setDoc(doc(db, 'workspaces', A, name, 'new'), { workspaceId: A }))
      await assertFails(updateDoc(doc(db, 'workspaces', A, name, 'record'), { workspaceId: A, tampered: true }))
      await assertFails(deleteDoc(doc(db, 'workspaces', A, name, 'record')))
    }
    await assertFails(getDocs(query(collectionGroup(db, 'leads'), where('workspaceId', '==', A))))
    for (const name of GLOBAL_COLLECTIONS) {
      await assertFails(getDoc(doc(db, name, 'record')))
      await assertFails(setDoc(doc(db, name, 'mine'), { workspaceId: A }))
    }
  })

  it('keeps legacy records inside their workspace', async () => {
    const db = as('adminA')
    await assertSucceeds(getDoc(doc(db, 'clients', `client-${A}`)))
    await assertFails(getDoc(doc(db, 'clients', `client-${B}`)))
    await assertFails(getDocs(query(collection(db, 'clients'), where('workspaceId', '==', B))))
    await assertFails(updateDoc(doc(db, 'clients', `client-${B}`), { name: 'stolen' }))
    await assertFails(updateDoc(doc(db, 'clients', `client-${A}`), { workspaceId: B }))
    await assertFails(setDoc(doc(db, 'clients', 'planted'), { workspaceId: B }))
    await assertFails(getDoc(doc(db, 'workspaces', B, 'members', 'adminB')))
  })

  it('gives sales users read access to Clients without write access to the legacy CRM', async () => {
    const db = as('salesA')
    await assertSucceeds(getDoc(doc(db, 'clients', `client-${A}`)))
    await assertSucceeds(getDocs(query(collection(db, 'clients'), where('workspaceId', '==', A))))
    await assertSucceeds(setDoc(doc(db, 'attendance', 'punch'), { workspaceId: A, userId: 'salesA', status: 'punched_in' }))
    await assertSucceeds(setDoc(doc(db, 'calendarEvents', 'follow-up'), { workspaceId: A }))
    await assertFails(getDoc(doc(db, 'invoices', `invoice-${A}`)))
    await assertFails(updateDoc(doc(db, 'clients', `client-${A}`), { name: 'changed' }))
    await assertFails(setDoc(doc(db, 'clients', 'new-by-sales'), { workspaceId: A }))
    await assertFails(deleteDoc(doc(db, 'clients', `client-${A}`)))
    await assertFails(getDocs(query(collection(db, 'employees'), where('workspaceId', '==', A))))
  })

  it('leaves existing roles unchanged and locks out disabled members', async () => {
    await assertSucceeds(setDoc(doc(as('devA'), 'clients', 'by-developer'), { workspaceId: A }))
    await assertSucceeds(getDoc(doc(as('devA'), 'invoices', `invoice-${A}`)))
    await assertFails(getDoc(doc(as('gone'), 'clients', `client-${A}`)))
  })

  it('lets an admin invite a sales user but not escalate to admin', async () => {
    const db = as('adminA')
    const invite = (role: string) => ({
      email: 'new@example.test', role, status: 'pending', createdBy: 'adminA',
      expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
    })
    await assertSucceeds(setDoc(doc(db, 'workspaces', A, 'invites', 'sales'), invite('sales_user')))
    await assertFails(setDoc(doc(db, 'workspaces', A, 'invites', 'admin'), invite('admin')))
    await assertFails(setDoc(doc(as('salesA'), 'workspaces', A, 'invites', 'self'), { ...invite('sales_user'), createdBy: 'salesA' }))
    await assertFails(updateDoc(doc(as('salesA'), 'workspaces', A, 'members', 'salesA'), { role: 'admin' }))
  })

  it('lets people record their own attendance, and only HR manage anyone else’s', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      await setDoc(doc(db, 'workspaces', A, 'members', 'hrA'), { userId: 'hrA', role: 'hr' })
      await setDoc(doc(db, 'attendance', 'closed'), { workspaceId: A, userId: 'devA', status: 'punched_out' })
    })
    const own = { workspaceId: A, userId: 'devA', status: 'punched_in' }
    const dev = as('devA')
    await assertSucceeds(setDoc(doc(dev, 'attendance', 'mine'), own))
    await assertSucceeds(updateDoc(doc(dev, 'attendance', 'mine'), { status: 'punched_out' }))
    await assertSucceeds(getDocs(query(collection(dev, 'attendance'), where('workspaceId', '==', A), where('userId', '==', 'devA'))))
    await assertFails(updateDoc(doc(dev, 'attendance', 'closed'), { workingHours: 12 }))
    await assertFails(deleteDoc(doc(dev, 'attendance', 'closed')))
    await assertFails(setDoc(doc(dev, 'attendance', 'for-someone-else'), { ...own, userId: 'salesA' }))
    await assertFails(getDoc(doc(as('salesA'), 'attendance', 'closed')))
    await assertFails(getDocs(query(collection(dev, 'attendance'), where('workspaceId', '==', A))))

    const hr = as('hrA')
    await assertSucceeds(getDocs(query(collection(hr, 'attendance'), where('workspaceId', '==', A))))
    await assertSucceeds(updateDoc(doc(hr, 'attendance', 'closed'), { workingHours: 8 }))
    await assertSucceeds(setDoc(doc(hr, 'attendance', 'absent'), { ...own, userId: 'salesA', status: 'absent' }))
    await assertSucceeds(deleteDoc(doc(hr, 'attendance', 'closed')))
    await assertFails(getDoc(doc(as('adminB'), 'attendance', 'mine')))
  })

  it('keeps a conversation between the two people in it', async () => {
    const chat = ['workspaces', A, 'chats', 'devA__salesA'] as const
    const message = { workspaceId: A, senderId: 'devA', text: 'hi' }
    const dev = as('devA')
    await assertSucceeds(setDoc(doc(dev, ...chat), { participantIds: ['devA', 'salesA'] }, { merge: true }))
    await assertSucceeds(setDoc(doc(dev, ...chat, 'messages', 'one'), message))
    await assertSucceeds(getDocs(query(collection(as('salesA'), 'workspaces', A, 'chats'), where('participantIds', 'array-contains', 'salesA'))))
    await assertSucceeds(getDocs(collection(as('salesA'), ...chat, 'messages')))
    await assertFails(setDoc(doc(as('salesA'), ...chat, 'messages', 'forged'), message))
    await assertFails(getDoc(doc(as('adminA'), ...chat)))
    await assertFails(getDocs(collection(as('adminA'), ...chat, 'messages')))
    await assertFails(updateDoc(doc(dev, ...chat), { participantIds: ['devA', 'adminA'] }))
  })

  // Regression: the permissions the six original roles had must not change.
  // Attendance is deliberately stricter now and is covered above.
  it('keeps the original permission matrix for every existing role and legacy collection', async () => {
    const roles = ['admin', 'project_manager', 'team_lead', 'developer', 'hr', 'finance']
    const collections = ['clients', 'contacts', 'projects', 'tasks', 'employees', 'payroll', 'invoices', 'clientSubscriptions', 'calendarEvents']
    const canRead = (role: string, name: string) => name !== 'payroll' || ['admin', 'finance', 'hr'].includes(role)
    const canWrite = (role: string, name: string) =>
      name === 'payroll' ? ['admin', 'finance'].includes(role)
        : name === 'employees' ? ['admin', 'hr'].includes(role)
          : true
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      for (const role of roles) {
        await setDoc(doc(db, 'workspaces', A, 'members', `matrix-${role}`), { userId: `matrix-${role}`, role })
        for (const name of collections) {
          await setDoc(doc(db, name, `m-${role}`), { workspaceId: A })
          await setDoc(doc(db, name, `d-${role}`), { workspaceId: A })
        }
      }
    })
    const expect = (allowed: boolean, operation: Promise<unknown>) => (allowed ? assertSucceeds(operation) : assertFails(operation))
    for (const role of roles) {
      const db = as(`matrix-${role}`)
      for (const name of collections) {
        await expect(canRead(role, name), getDoc(doc(db, name, `m-${role}`)))
        await expect(canRead(role, name), getDocs(query(collection(db, name), where('workspaceId', '==', A))))
        await expect(canWrite(role, name), setDoc(doc(db, name, `new-${role}`), { workspaceId: A }))
        await expect(canWrite(role, name), updateDoc(doc(db, name, `m-${role}`), { note: 'changed' }))
        await expect(canWrite(role, name), deleteDoc(doc(db, name, `d-${role}`)))
      }
    }
  })
})
