import { useEffect } from 'react'
import {
  useInfiniteQuery,
  useQueries,
  useQuery,
  useQueryClient,
  replaceEqualDeep,
} from '@tanstack/react-query'
import { agentSnapshotIsOlder } from '@/pages/agent/utils/events'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'
import {
  getAgentCatalog,
  getAgentRun,
  getAgentSession,
  getAgentSessions,
  getCreativeSkills,
  getAgentTodos,
} from '@/pages/agent/services/agent'
import { agentRunActive, agentSessionTitle } from '@/pages/agent/utils/presentation'

export function useAgentWorkspace(
  userId: string,
  sessionId: string | undefined,
  visibleTurns: number,
  canvasId?: string,
) {
  const client = useQueryClient()
  const catalog = useQuery({
    queryKey: ['agent-models', userId],
    queryFn: getAgentCatalog,
    retry: false,
  })
  const skills = useQuery({
    queryKey: ['creative-skills', userId],
    queryFn: getCreativeSkills,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const sessions = useInfiniteQuery({
    queryKey: ['agent-sessions', userId, canvasId],
    queryFn: ({ pageParam }) => getAgentSessions(pageParam, canvasId),
    initialPageParam: '',
    getNextPageParam: (page) =>
      page.sessions.length === 50 ? page.sessions.at(-1)?.id : undefined,
    retry: false,
    select: (data) => ({
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        sessions: page.sessions.map((item) => ({ ...item, title: agentSessionTitle(item.title) })),
      })),
    }),
  })
  const session = useQuery({
    queryKey: ['agent-session', userId, sessionId, canvasId],
    queryFn: () => getAgentSession(sessionId!, canvasId),
    enabled: !!sessionId,
    retry: false,
    select: (data) => ({
      ...data,
      session: { ...data.session, title: agentSessionTitle(data.session.title) },
    }),
    refetchOnMount: 'always',
    refetchInterval: (q) => (q.state.data?.runs.some(agentRunActive) ? 1500 : false),
  })
  const runs = session.isSuccess ? (session.data.runs.slice(-visibleTurns) ?? []) : []
  const details = useQueries({
    queries: runs.map((run) => ({
      queryKey: ['agent-run', userId, run.id, canvasId],
      queryFn: () => getAgentRun(run.id, canvasId),
      structuralSharing: (previous: unknown, next: unknown) =>
        agentSnapshotIsOlder(previous as AgentRunDetail | undefined, next as AgentRunDetail)
          ? previous
          : replaceEqualDeep(previous, next),
      retry: false,
      refetchInterval: (q: { state: { data?: Awaited<ReturnType<typeof getAgentRun>> } }) =>
        agentRunActive(q.state.data?.run ?? run) ? 1500 : false,
    })),
  })
  const todos = useQuery({
    queryKey: ['agent-todos', userId, sessionId, canvasId],
    queryFn: ({ signal }) => getAgentTodos(sessionId!, signal, canvasId),
    enabled: !!sessionId && session.isSuccess,
    retry: false,
    refetchOnMount: 'always',
    refetchInterval: session.data?.runs.some(agentRunActive) ? 1500 : false,
  })
  // Also catch the final transaction when session polling observes completion
  // before the Todo poll. A terminal run must not leave a stale active task.
  useEffect(() => {
    if (sessionId)
      void client.invalidateQueries({ queryKey: ['agent-todos', userId, sessionId, canvasId] })
  }, [client, userId, sessionId, canvasId, session.dataUpdatedAt])
  return { catalog, skills, sessions, session, runs, details, todos }
}
