import { useEffect, useRef, type MutableRefObject } from 'react'
import { useStore } from 'zustand'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { respondStudioScene } from '@/pages/studio/services/studios'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioPersistence } from '@/pages/studio/services/persistence'
import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'
import type { StudioSceneResponse } from '@/types/studio'

export function useStudioSceneBridge(
  session: StudioSession,
  persistence: StudioPersistence,
  runtime: MutableRefObject<StudioRuntime | null>,
  turn: AgentRunDetail | undefined,
  refresh: () => Promise<unknown>,
  onError: (error: string) => void,
) {
  const hydrated = useStore(session.store, (s) => s.hydrated)
  const step =
    turn?.run.status === 'waiting_external' && turn.run.waitingReason === 'studio_scene'
      ? turn.steps.find((s) => s.name === 'studio_read_scene' && s.status !== 'completed')
      : undefined
  const runId = step ? turn?.run.id : undefined
  const sessionId = step ? turn?.run.sessionId : undefined
  const stepId = step?.id
  const pending = useRef<{ run: string; input: StudioSceneResponse } | null>(null)
  useEffect(() => {
    if (!hydrated || !runId || !sessionId || !stepId) return
    let stopped = false,
      busy = false
    const respond = async () => {
      if (stopped || busy) return
      const state = session.store.getState()
      if (state.editing || state.exporting || state.mode === 'conflict' || state.mode === 'error')
        return
      busy = true
      try {
        if (pending.current?.run !== runId || pending.current.input.stepId !== stepId) {
          await persistence.flush()
          const current = session.store.getState()
          if (stopped || current.editing || current.sequence !== current.acknowledged) return
          const ids = [
            ...new Set([
              ...(current.selectedId ? [current.selectedId] : []),
              ...(current.cameraId && current.cameraId !== 'timeline' ? [current.cameraId] : []),
              ...current.tree.filter((item) => item.kind === 'camera').map((item) => item.id),
              ...current.tree.map((item) => item.id),
            ]),
          ].slice(0, 32)
          const items = runtime.current?.readEditorObjects(ids)
          if (!items) return
          pending.current = {
            run: runId,
            input: {
              requestId: crypto.randomUUID(),
              sessionId,
              stepId,
              projectRevision: current.revision,
              context: {
                selectedId: current.selectedId ?? '',
                cameraId: current.cameraId ?? '',
                time: current.time,
                objects: items.map(({ depth: _depth, parentId: _parentId, ...item }) => item),
              },
            },
          }
        }
        if (stopped) return
        await respondStudioScene(state.projectId, runId, pending.current.input)
        stopped = true
        pending.current = null
        await refresh()
      } catch (error) {
        if (stopped) return
        // Retry unknown read acknowledgements with the same body, never generation.
        // A definite rejection requires reconciling the run; do not overwrite a newer revision.
        if (error instanceof APIError && error.status >= 400 && error.status < 500) {
          stopped = true
          await refresh()
        }
        onError(error instanceof Error ? error.message : '当前场景读取失败')
      } finally {
        busy = false
      }
    }
    void respond()
    const timer = setInterval(() => {
      void respond()
    }, 1000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [hydrated, runId, sessionId, stepId, session, persistence, runtime, refresh, onError])
}
