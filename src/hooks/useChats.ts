import { useEffect, useState } from 'react'
import { chatService, type ChatSummary } from '@/services/chatService'
import { useAuthStore } from '@/hooks/useAuthStore'
import { errorMessage } from '@/lib/errors'

export function useChats() {
  const identity = useAuthStore((s) => `${s.user?.uid ?? ''}|${s.user?.workspaceId ?? ''}`)
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    setChats([])
    setError('')
    if (identity.startsWith('|') || identity.endsWith('|')) return
    return chatService.subscribeChats(setChats, (e) => setError(errorMessage(e)))
  }, [identity])

  return { chats, error }
}
