import { createContext, useContext, useEffect, type RefObject } from 'react'
import type { AgentRun } from '@opengencanvas/client/types/agent'
import { agentRunActive } from '@/pages/agent/utils/presentation'

export const CanvasMeetingContext = createContext<{
  meeting: { requestId?: string } | null
  setAnchor: (element: HTMLDivElement | null) => void
  entry: RefObject<HTMLButtonElement | null>
  meet: () => void
  dismiss: () => void
  shoot: (requestId: string) => void
  subscribe: (notify: () => void) => () => void
  hasWork: (runId: string) => boolean
} | null>(null)

// Match the submitted turn even when the first send creates a new session.
// An unrelated job, node preparation or approval prompt cannot break the line.
export function useCanvasMeeting(runs: AgentRun[] | undefined) {
  const crew = useContext(CanvasMeetingContext)
  const requestId = crew?.meeting?.requestId
  const run = requestId ? runs?.find((r) => r.requestId === requestId) : undefined
  const dismiss = crew?.dismiss
  const subscribe = crew?.subscribe
  const hasWork = crew?.hasWork
  useEffect(() => {
    if (!run || !dismiss || !hasWork || !subscribe) return
    if (run.stopRequested || !agentRunActive(run) || hasWork(run.id)) return dismiss()
    return subscribe(() => {
      if (hasWork(run.id)) dismiss()
    })
  }, [run, dismiss, hasWork, subscribe])
  if (!crew?.meeting) return null
  return { requestId, setAnchor: crew.setAnchor, shoot: crew.shoot, dismiss: crew.dismiss }
}
