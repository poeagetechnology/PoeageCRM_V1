import { useEffect, useState } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useAuthStore } from '@/hooks/useAuthStore'

/** The company name printed on invoices, slips and certificates. */
export function useWorkspaceName() {
  const workspaceId = useAuthStore((s) => s.user?.workspaceId)
  const [name, setName] = useState('PoeageCRM')
  useEffect(() => {
    if (!workspaceId) return
    let cancelled = false
    getDoc(doc(db, 'workspaces', workspaceId))
      .then((snap) => { if (!cancelled && snap.data()?.name) setName(String(snap.data()!.name)) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [workspaceId])
  return name
}
