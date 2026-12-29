import { PersistenceContext } from '@/pages/canvas/components/context'
import { useContext, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getAgentEvents } from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { agentRunActive } from '@/pages/agent/utils/presentation'
import type { AgentRun } from '@opengencanvas/client/types/agent'

// Events invalidate complete snapshots. Never apply a partial Todo batch or advance
// to latestCursor. The next request starts after the newly committed snapshot cursor.
export function useAgentEvents(userId: string, run: AgentRun) {
  const canvasId = useContext(PersistenceContext)?.controller.canvasId
  const client = useQueryClient()
  const events = useQuery({
    queryKey: ['agent-events', userId, run.id, canvasId, run.eventCursor],
    queryFn: ({ signal }) => getAgentEvents(run.id, run.eventCursor, signal, canvasId),
    enabled: agentRunActive(run),
    refetchInterval: 1000,
    retry: false,
    gcTime: 0,
  })
  const needsSnapshot =
    !!events.data?.events.length ||
    (events.error instanceof APIError && events.error.status === 409)
  useEffect(() => {
    if (!needsSnapshot) return
    void client.invalidateQueries({ queryKey: ['agent-run', userId, run.id] })
    void client.invalidateQueries({ queryKey: ['agent-session', userId, run.sessionId] })
    void client.invalidateQueries({ queryKey: ['agent-todos', userId, run.sessionId] })
  }, [
    client,
    needsSnapshot,
    events.dataUpdatedAt,
    events.errorUpdatedAt,
    userId,
    run.id,
    run.sessionId,
  ])
  return events
}
