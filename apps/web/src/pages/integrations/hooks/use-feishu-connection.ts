import { integrationsMessages } from '@/i18n/messages/integrations'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { disconnectFeishu, getFeishuConnection } from '@/pages/integrations/services/integrations'

export function useFeishuConnection(userId: string) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['feishu-connection', userId],
    queryFn: ({ signal }) => getFeishuConnection(signal),
    retry: false,
    staleTime: 0,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const lock = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [userId])
  async function disconnect() {
    if (lock.current || !query.isSuccess) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await disconnectFeishu()
      if (active.current)
        await client.invalidateQueries({ queryKey: ['feishu-connection', userId] })
    } catch (cause) {
      if (active.current)
        setError(cause instanceof Error ? cause.message : integrationsMessages.disconnectFailed)
    } finally {
      lock.current = false
      if (active.current) setBusy(false)
    }
  }
  return { query, disconnect, busy, error }
}
