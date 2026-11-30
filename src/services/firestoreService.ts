import {
  collection, doc, getDocs, getDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, serverTimestamp, type QueryConstraint,
} from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useAuthStore } from '@/hooks/useAuthStore'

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
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as T))
    },

    async getById(id: string): Promise<T | null> {
      getWorkspaceId()
      const snap = await getDoc(doc(db, collectionName, id))
      return snap.exists() ? ({ id: snap.id, ...snap.data() } as T) : null
    },

    async create(data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>): Promise<T> {
      const workspaceId = getWorkspaceId()
      const sanitizedData = Object.fromEntries(
        Object.entries(data).filter(([, value]) => value !== undefined)
      ) as Omit<T, 'id' | 'createdAt' | 'updatedAt'>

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
      const sanitizedData = Object.fromEntries(
        Object.entries(data).filter(([key, value]) => key !== 'workspaceId' && value !== undefined)
      ) as Partial<Omit<T, 'id' | 'createdAt'>>
      if (Object.keys(sanitizedData).length === 0) {
        await updateDoc(doc(db, collectionName, id), { updatedAt: serverTimestamp() })
      } else {
        await updateDoc(doc(db, collectionName, id), { ...sanitizedData, updatedAt: serverTimestamp() })
      }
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
