import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { subscribeAgentSession } from '@/pages/agent/services/agent'
import { applyAgentDelta } from '@/pages/agent/utils/events'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

export function useAgentSessionStream(userId: string, sessionId?: string, canvasId?: string) {
  const client = useQueryClient()
  const [state, setState] = useState<'connecting' | 'live' | 'reconnecting'>('connecting')
  useEffect(() => {
    if (!sessionId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let cursor = 0
    const runs = new Set<string>()
    let refreshSession = false
    let refreshTitle = false
    const flush = () => {
      timer = undefined
      for (const id of runs) void client.invalidateQueries({ queryKey: ['agent-run', userId, id] })
      runs.clear()
      if (refreshSession || refreshTitle)
        void client.invalidateQueries({ queryKey: ['agent-session', userId, sessionId] })
      if (refreshTitle) {
        refreshTitle = false
        void client.invalidateQueries({ queryKey: ['agent-sessions', userId] })
      }
      if (refreshSession) {
        refreshSession = false
        for (const key of ['agent-todos', 'agent-media', 'agent-session-canvas-operations'])
          void client.invalidateQueries({ queryKey: [key, userId, sessionId] })
      }
    }
    const close = subscribeAgentSession(
      sessionId,
      {
        onState: (next) => {
          setState(next)
          if (next === 'live') {
            refreshSession = true
            flush()
          }
        },
        onEvent: (event) => {
          if (
            !event.sessionSequence ||
            event.sessionSequence <= cursor ||
            event.sessionId !== sessionId
          )
            return
          cursor = event.sessionSequence
          if (event.type === 'session_title_updated') {
            refreshTitle = true
            timer ??= setTimeout(flush, 100)
            return
          }
          if (event.type === 'message_delta')
            client.setQueryData<AgentRunDetail>(
              ['agent-run', userId, event.runId, canvasId],
              (detail) => applyAgentDelta(detail, event),
            )
          runs.add(event.runId)
          if (event.parentRunId) runs.add(event.rootRunId)
          if (event.type !== 'message_delta') refreshSession = true
          timer ??= setTimeout(flush, 100)
        },
        onReset: () => {
          cursor = 0
          refreshSession = true
          flush()
        },
      },
      canvasId,
    )
    return () => {
      close()
      clearTimeout(timer)
    }
  }, [client, userId, sessionId, canvasId])
  return state
}
