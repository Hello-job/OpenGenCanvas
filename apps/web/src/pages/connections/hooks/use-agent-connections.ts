import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getConnectionConsent,
  listAgentConnections,
  revokeAgentConnection,
  allowAccountConnection,
} from '@/pages/connections/services/connectors'

export function useAgentConnections() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['agent-connections'],
    queryFn: listAgentConnections,
    retry: false,
  })
  const revoke = useMutation({
    mutationFn: revokeAgentConnection,
    retry: false,
    onSuccess: () => client.invalidateQueries({ queryKey: ['agent-connections'] }),
  })
  const allowAccount = useMutation({
    mutationFn: allowAccountConnection,
    retry: false,
    onSuccess: () => client.invalidateQueries({ queryKey: ['agent-connections'] }),
  })
  return { query, revoke, allowAccount }
}

export function useConnectionConsent(requestId: string) {
  const consent = useQuery({
    queryKey: ['connection-consent', requestId],
    queryFn: () => getConnectionConsent(requestId),
    enabled: !!requestId,
    retry: false,
    refetchOnWindowFocus: false,
  })
  return { consent }
}
