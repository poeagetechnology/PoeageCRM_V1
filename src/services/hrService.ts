// Deduction rules and monthly bonuses, shared by everyone who runs payroll.
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useAuthStore } from '@/hooks/useAuthStore'
import { DEFAULT_HR_SETTINGS, type HrSettings } from '@/lib/salary'

function settingsDoc(id: string) {
  const workspaceId = useAuthStore.getState().user?.workspaceId
  if (!workspaceId) throw new Error('Your account is not connected to a workspace.')
  return doc(db, 'workspaces', workspaceId, 'hrSettings', id)
}

export const hrService = {
  async getSettings(): Promise<HrSettings> {
    const snap = await getDoc(settingsDoc('config'))
    return { ...DEFAULT_HR_SETTINGS, ...(snap.data() as Partial<HrSettings> | undefined) }
  },

  async saveSettings(settings: HrSettings) {
    await setDoc(settingsDoc('config'), { ...settings, updatedAt: serverTimestamp() })
  },

  /** `month` is YYYY-MM. Bonuses are keyed by employee ID. */
  async getBonuses(month: string): Promise<Record<string, number>> {
    const snap = await getDoc(settingsDoc(`bonuses-${month}`))
    return (snap.data()?.amounts as Record<string, number> | undefined) ?? {}
  },

  async saveBonus(month: string, employeeId: string, amount: number) {
    await setDoc(settingsDoc(`bonuses-${month}`), { amounts: { [employeeId]: amount }, updatedAt: serverTimestamp() }, { merge: true })
  },
}
