import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getAgentMedia } from '@/pages/agent/services/agent'
import { getAgentMediaModels } from '@/services/api/media-models'

export function useAgentMediaModels(userId: string, canvasId?: string) {
  return useQuery({
    queryKey: ['agent-media-models', userId, canvasId],
    queryFn: ({ signal }) => getAgentMediaModels(signal, canvasId),
    retry: false,
  })
}
export function useAgentMedia(
  userId: string,
  sessionId?: string,
  active = false,
  canvasId?: string,
) {
  const client = useQueryClient()
  useEffect(() => {
    if (sessionId)
      void client.invalidateQueries({ queryKey: ['agent-media', userId, sessionId, canvasId] })
  }, [client, userId, sessionId, active, canvasId])
  return useQuery({
    queryKey: ['agent-media', userId, sessionId, canvasId],
    queryFn: ({ signal }) => getAgentMedia(sessionId!, signal, canvasId),
    enabled: !!sessionId,
    retry: false,
    refetchInterval: (query) =>
      active ||
      query.state.data?.requests.some(
        (request) =>
          request.status === 'pending' ||
          (request.generation &&
            ['queued', 'submitting', 'processing', 'saving'].includes(request.generation.status)),
      )
        ? 1500
        : false,
  })
}
