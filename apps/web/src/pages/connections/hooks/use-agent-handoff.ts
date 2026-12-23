import { connectionsMessages } from '@/i18n/messages/connections'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listAgentConnections } from '@/pages/connections/services/connectors'
import { agentHandoff, type HandoffCanvas } from '@/pages/connections/handoff'
import { agentClients, type AgentClientId } from '@/pages/connections/agent-clients'

export function useAgentHandoff(open: boolean, canvas: HandoffCanvas) {
  const [selectedClientId, setClientId] = useState<AgentClientId>('chatgpt')
  const clientId = agentClients.some((client) => client.id === selectedClientId)
    ? selectedClientId
    : 'chatgpt'
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const query = useQuery({
    queryKey: ['agent-connections'],
    queryFn: listAgentConnections,
    enabled: open,
    retry: false,
    refetchOnWindowFocus: false,
  })
  let handoff: ReturnType<typeof agentHandoff> | undefined
  let addressError = ''
  if (query.isSuccess) {
    try {
      handoff = agentHandoff(clientId, query.data.mcpUrl, canvas)
    } catch {
      addressError = connectionsMessages.invalidAddress
    }
  }
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(''), 3000)
    return () => clearTimeout(timer)
  }, [feedback])
  const selectClient = (id: AgentClientId) => {
    setClientId(id)
    setFeedback('')
    setError('')
  }
  const run = async (action: () => Promise<unknown>, success: string) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      await action()
      setFeedback(success)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : connectionsMessages.operationFailed)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const copy = (text: string, success: string) =>
    run(async () => {
      if (!navigator.clipboard?.writeText) throw new Error(connectionsMessages.clipboardUnavailable)
      await navigator.clipboard.writeText(text)
    }, success)
  return {
    clientId,
    selectClient,
    handoff,
    query,
    ready: !!handoff && query.isSuccess && !query.isFetching,
    error: error || addressError || query.error?.message || '',
    feedback,
    busy,
    run,
    copy,
  }
}
