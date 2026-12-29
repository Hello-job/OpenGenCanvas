import { agentMessages } from '@/i18n/messages/agent'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { decideAgentCanvasOperation, getAgentCanvasOperations } from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { AgentCanvasOperation } from '@opengencanvas/client/types/agent'

export function useAgentCanvasOperations(
  editor: CanvasEditor,
  controller: CanvasSaveController,
  userId: string,
  canvasId: string,
  enabled: boolean,
) {
  const client = useQueryClient()
  const busy = useRef(false)
  const paused = useRef(new Set<string>())
  const [error, setError] = useState('')
  const query = useQuery({
    queryKey: ['agent-canvas-operations', userId, canvasId],
    queryFn: ({ signal }) => getAgentCanvasOperations(canvasId, signal),
    enabled,
    retry: false,
    refetchInterval: 700,
  })
  const decide = useCallback(
    async (op: AgentCanvasOperation, approve: boolean) => {
      if (busy.current || op.canvasId !== canvasId) return
      busy.current = true
      try {
        if (approve) await controller.applyAgentBatch(op.batch)
        await decideAgentCanvasOperation(op.id, approve ? 'applied' : 'rejected', '', canvasId)
        paused.current.delete(op.id)
        setError('')
        await Promise.all([
          client.invalidateQueries({ queryKey: ['agent-canvas-operations', userId, canvasId] }),
          client.invalidateQueries({
            queryKey: ['agent-session-canvas-operations', userId, op.sessionId],
          }),
        ])
      } catch (e) {
        paused.current.add(op.id)
        if (e instanceof APIError && [409, 423, 400, 404].includes(e.status)) {
          const code =
            e.status === 423
              ? 'canvas_read_only'
              : e.status === 409
                ? 'canvas_revision_changed'
                : 'invalid_canvas_operation'
          await decideAgentCanvasOperation(op.id, 'conflict', code, canvasId).catch(() => {})
          await controller.rejectExternalWrite(e)
        }
        setError(e instanceof Error ? e.message : agentMessages.canvasOperation.failed)
        throw e
      } finally {
        busy.current = false
      }
    },
    [canvasId, client, controller, userId],
  )
  useEffect(() => {
    if (!enabled || query.isError || !editor.read().writable || busy.current) return
    const next = query.data?.operations.find(
      (op) =>
        op.status === 'pending' &&
        (op.permissionMode === 'automatic' || op.kind === 'media_prepare') &&
        !paused.current.has(op.id),
    )
    if (next) void decide(next, true).catch(() => {})
  }, [decide, editor, enabled, query.data, query.isError])
  const applied = useMemo(
    () =>
      new Set(query.data?.operations.filter((op) => op.status === 'applied').map((op) => op.id)),
    [query.data],
  )
  return {
    decide,
    error: query.isError ? agentMessages.workspace.loadCanvasOperationsFailed : error,
    applied,
  }
}
