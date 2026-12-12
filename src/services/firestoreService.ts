import {
  collection, doc, getDocs, getDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, serverTimestamp, type QueryConstraint,
} from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useAuthStore } from '@/hooks/useAuthStore'

// Empty number inputs arrive as NaN and unset fields as undefined; neither is stored.
const clean = (data: object, omit: string[] = []) => Object.fromEntries(
  Object.entries(data)
    .filter(([key, value]) => value !== undefined && !omit.includes(key))
    .map(([key, value]) => [key, typeof value === 'number' && Number.isNaN(value) ? 0 : value]),
)

const millis = (value: unknown) =>
  value && typeof (value as { toMillis?: () => number }).toMillis === 'function'
    ? (value as { toMillis: () => number }).toMillis()
    : typeof value === 'string' ? Date.parse(value) || 0 : 0

export function createFirestoreService<T extends { id: string }>(collectionName: string) {
  const getWorkspaceId = () => {
    const workspaceId = useAuthStore.getState().user?.workspaceId
    if (!workspaceId) throw new Error('Your account is not connected to a workspace. Sign out and sign in again.')
    return workspaceId
  }
  const col = () => collection(db, collectionName)

  return {
    async getAll(constraints: QueryConstraint[] = []): Promise<T[]> {
      const workspaceId = getWorkspaceId()
      const q = query(col(), where('workspaceId', '==', workspaceId), ...constraints)
      const snap = await getDocs(q)
      const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id } as T))
      // Newest first, unless the caller asked for its own order.
      if (constraints.some((c) => c.type === 'orderBy')) return rows
      return rows.sort((a, b) => millis((b as { createdAt?: unknown }).createdAt) - millis((a as { createdAt?: unknown }).createdAt))
    },

    async getById(id: string): Promise<T | null> {
      getWorkspaceId()
      try {
        const snap = await getDoc(doc(db, collectionName, id))
        return snap.exists() ? ({ ...snap.data(), id: snap.id } as T) : null
      } catch (e) {
        // The rules refuse a read of a record that does not exist.
        if ((e as { code?: string }).code === 'permission-denied') return null
        throw e
      }
    },

    async create(data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>): Promise<T> {
      const workspaceId = getWorkspaceId()
      const sanitizedData = clean(data, ['id']) as Omit<T, 'id' | 'createdAt' | 'updatedAt'>

      const ref = await addDoc(col(), {
        ...sanitizedData,
        workspaceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
      return { id: ref.id, ...sanitizedData, workspaceId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as unknown as T
    },

    async update(id: string, data: Partial<Omit<T, 'id' | 'createdAt'>>): Promise<void> {
      getWorkspaceId()
      const sanitizedData = clean(data, ['id', 'workspaceId', 'createdAt'])
      await updateDoc(doc(db, collectionName, id), { ...sanitizedData, updatedAt: serverTimestamp() })
    },

    async delete(id: string): Promise<void> {
      getWorkspaceId()
      await deleteDoc(doc(db, collectionName, id))
    },

    // Helpers
    where, orderBy, limit,
  }
}

export const clientsService = createFirestoreService<import('@/types').Client>('clients')
export const contactsService = createFirestoreService<import('@/types').Contact>('contacts')
export const projectsService = createFirestoreService<import('@/types').Project>('projects')
export const tasksService = createFirestoreService<import('@/types').Task>('tasks')
export const employeesService = createFirestoreService<import('@/types').Employee>('employees')
export const payrollService = createFirestoreService<import('@/types').PayrollRecord>('payroll')
export const invoicesService = createFirestoreService<import('@/types').Invoice>('invoices')
export const certificationsService = createFirestoreService<import('@/types').Certification>('certifications')
export const clientSubscriptionsService = createFirestoreService<import('@/types').ClientSubscription>('clientSubscriptions')
export const calendarService = createFirestoreService<import('@/types').CalendarEvent>('calendarEvents')
