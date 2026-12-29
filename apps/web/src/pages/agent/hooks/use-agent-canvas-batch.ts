import { agentMessages } from '@/i18n/messages/agent'
import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { decideAgentMediaBatch } from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { validateCanvasReplay } from '@/pages/agent/components/canvas/canvas-submit'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'
import type { components } from '@opengencanvas/contracts'

type Decision = components['schemas']['AgentMediaBatchDecision']
export function useAgentCanvasBatch(
  editor: CanvasEditor,
  controller: CanvasSaveController,
  userId: string,
  canvasId: string,
) {
  const client = useQueryClient()
  const processing = useRef(new Set<number>())
  const paused = useRef(new Set<number>())
  const [issues, setIssues] = useState<Record<string, string>>({})
  const approveBatch = useCallback(
    async (requests: AgentMediaRequest[], explicit = false) => {
      const first = requests[0]
      if (!first || requests.length < 2 || processing.current.has(first.stepId)) return
      if (!explicit && paused.current.has(first.stepId)) return
      processing.current.add(first.stepId)
      const key = `opengencanvas:canvas-agent-batch:${userId}:${canvasId}:${first.stepId}`
      try {
        if (
          requests.some(
            (r) =>
              r.stepId !== first.stepId ||
              r.runId !== first.runId ||
              r.canvasId !== canvasId ||
              !r.canvasNodeId,
          )
        )
          throw new Error(agentMessages.canvasOperation.batchRequestChanged)
        const validate = () =>
          requests.forEach((r) => validateCanvasReplay(editor, r, r.canvasNodeId!))
        validate()
        const saved = sessionStorage.getItem(key)
        let input: Decision
        if (saved) {
          if (!explicit) throw new Error(agentMessages.canvasOperation.batchUnconfirmed)
          input = JSON.parse(saved) as Decision
          if (
            input.requests.length !== requests.length ||
            input.requests.some((r) => !requests.some((item) => item.id === r.id))
          )
            throw new Error(agentMessages.canvasOperation.batchRequestChanged)
        } else {
          const scope = await controller.beforeOperation()
          validate()
          input = {
            requests: requests.map((r) => ({ id: r.id, revision: r.revision })),
            approve: true,
            canvas: {
              revision: first.revision,
              canvasRevision: scope.canvasRevision,
              sessionId: scope.sessionId,
              leaseGeneration: scope.leaseGeneration,
            },
          }
          sessionStorage.setItem(key, JSON.stringify(input))
        }
        const accepted = await decideAgentMediaBatch(first.id, input, canvasId)
        sessionStorage.removeItem(key)
        paused.current.delete(first.stepId)
        setIssues((current) => {
          const next = { ...current }
          for (const r of requests) delete next[r.id]
          return next
        })
        for (const r of accepted.requests) {
          if (
            r.canvasNodeId &&
            r.generation &&
            editor.read().writable &&
            editor.read().nodes.some((n) => n.id === r.canvasNodeId) &&
            !editor.images.read().nodeTasks[r.canvasNodeId]
          )
            editor.images.acceptTask(r.canvasNodeId, r.generation)
        }
        await Promise.all([
          client.invalidateQueries({ queryKey: ['agent-canvas-media', userId, canvasId] }),
          client.invalidateQueries({ queryKey: ['agent-media', userId, first.sessionId] }),
        ])
      } catch (e) {
        paused.current.add(first.stepId)
        if (e instanceof APIError && e.status < 500) sessionStorage.removeItem(key)
        await controller.rejectExternalWrite(e)
        const message = e instanceof Error ? e.message : agentMessages.canvasOperation.batchFailed
        setIssues((current) => ({
          ...current,
          ...Object.fromEntries(requests.map((r) => [r.id, message])),
        }))
        throw e
      } finally {
        processing.current.delete(first.stepId)
      }
    },
    [canvasId, client, controller, editor, userId],
  )
  return { approveBatch, issues }
}
