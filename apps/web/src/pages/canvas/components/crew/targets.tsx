import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { PersistenceContext } from '../context'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import { isMediaTaskActionActive } from '@/lib/media/task-actions'
import { imageCrewRoles, type ImageCrewRole } from '@/pages/agent/utils/image-crew'
import type { PaintFrame } from './painting'

// Only an accepted image task with a currently mounted status surface is eligible.
// The normal node remains the sole owner of results, errors and task actions.
export function paintTaskKey(task: ImageTask | undefined, nodeId: string) {
  if (
    !task ||
    (task.kind ?? 'image') !== 'image' ||
    isMediaTaskActionActive(task.mediaAction) ||
    !['queued', 'submitting', 'processing', 'saving'].includes(task.status)
  )
    return
  return nodeId + '/' + task.id
}

interface Job {
  runId: string
  ownerRunId: string
  role: ImageCrewRole
}

// The same canvas node may later be reused for a manual generation. Only the
// exact task accepted by the Agent can make that node a crew destination.
export function agentPaintJobs(canvasId: string, requests: readonly AgentMediaRequest[]) {
  const jobs = new Map<string, Job>()
  for (const request of requests) {
    if (
      request.canvasId !== canvasId ||
      !request.canvasNodeId ||
      request.kind !== 'image' ||
      request.status !== 'approved' ||
      (request.canvasResultState && request.canvasResultState !== 'waiting')
    )
      continue
    const taskId = request.generationTaskId ?? request.generation?.id
    if (!taskId || (request.generation && request.generation.id !== taskId)) continue
    const role = request.crewAgentId ?? 'main'
    const ownerRunId = request.crewRunId ?? request.runId
    if (
      !ownerRunId ||
      !imageCrewRoles.includes(role) ||
      !!request.crewRunId !== !!request.crewAgentId ||
      (role === 'main') !== (ownerRunId === request.runId)
    )
      continue
    jobs.set(request.canvasNodeId + '/' + taskId, { runId: request.runId, ownerRunId, role })
  }
  return jobs
}

export function createPaintTargets() {
  const registered = new Map<Element, Job & { key: string; status: PaintFrame['status'] }>()
  const elements = new Map<string, HTMLDivElement>()
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((listener) => listener())
  let observer: IntersectionObserver | undefined
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    hasWork(runId?: string) {
      if (!runId) return registered.size > 0
      for (const job of registered.values()) if (job.runId === runId) return true
      return false
    },
    register(key: string, job: Job & { status: PaintFrame['status'] }, element: HTMLDivElement) {
      if (!observer && typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            const key = registered.get(entry.target)?.key
            if (!key) continue
            if (entry.isIntersecting) elements.set(key, entry.target as HTMLDivElement)
            else if (elements.get(key) === entry.target) elements.delete(key)
          }
          notify()
        })
      }
      registered.set(element, { key, ...job })
      elements.set(key, element)
      if (observer) observer.observe(element)
      notify()
      return () => {
        observer?.unobserve(element)
        registered.delete(element)
        if (elements.get(key) === element) elements.delete(key)
        if (!registered.size) {
          observer?.disconnect()
          observer = undefined
        }
        notify()
      }
    },
    element: (key: string) => elements.get(key),
    hasVisible: () => elements.size > 0,
    read(bounds: DOMRect) {
      const frames: PaintFrame[] = []
      for (const [key, element] of elements) {
        const rect = element.getBoundingClientRect()
        const x = rect.left - bounds.left,
          y = rect.top - bounds.top
        const viewport = {
          left: Math.max(0, x),
          top: Math.max(0, y),
          right: Math.min(bounds.width, x + rect.width),
          bottom: Math.min(bounds.height, y + rect.height),
        }
        if (viewport.right - viewport.left < 44 || viewport.bottom - viewport.top < 34) continue
        const job = registered.get(element)
        if (!job) continue
        frames.push({
          key,
          role: job.role,
          status: job.status,
          ownerRunId: job.ownerRunId,
          x,
          y,
          width: rect.width,
          height: rect.height,
          viewport,
        })
      }
      return frames
    },
  }
}

type Targets = ReturnType<typeof createPaintTargets>
const PaintTargetsContext = createContext<{ targets: Targets; jobs: Map<string, Job> } | null>(null)

export function AgentPaintProvider({
  targets,
  children,
}: {
  targets: Targets | null
  children: ReactNode
}) {
  const canvasId = useContext(PersistenceContext)?.controller.canvasId
  const requests = useContext(CanvasAgentBridgeContext)?.mediaRequests
  const value = useMemo(
    () =>
      targets && canvasId && requests
        ? { targets, jobs: agentPaintJobs(canvasId, requests) }
        : null,
    [canvasId, requests, targets],
  )
  return <PaintTargetsContext.Provider value={value}>{children}</PaintTargetsContext.Provider>
}

export function PaintTarget({ taskKey, status }: { taskKey: string; status: ImageTask['status'] }) {
  const context = useContext(PaintTargetsContext)
  const targets = context?.targets
  const job = context?.jobs.get(taskKey)
  const { runId, ownerRunId, role } = job ?? {}
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (
      status !== 'processing' &&
      status !== 'queued' &&
      status !== 'submitting' &&
      status !== 'saving'
    )
      return
    if (targets && runId && ownerRunId && role && ref.current)
      return targets.register(taskKey, { runId, ownerRunId, role, status }, ref.current)
  }, [targets, taskKey, runId, ownerRunId, role, status])
  return job ? (
    <div aria-hidden="true" ref={ref} className="absolute inset-0 overflow-hidden" />
  ) : null
}
