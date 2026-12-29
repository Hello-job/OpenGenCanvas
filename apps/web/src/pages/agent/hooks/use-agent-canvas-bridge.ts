import { agentMessages } from '@/i18n/messages/agent'
import { useAgentCanvasBatch } from '@/pages/agent/hooks/use-agent-canvas-batch'
import { useAgentCanvasOperations } from '@/pages/agent/hooks/use-agent-canvas-operations'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { selectModel } from '@opengencanvas/client/lib/models/parameters'
import { sameParameters, validateCanvasReplay } from '@/pages/agent/components/canvas/canvas-submit'
import { getAgentCanvasMedia, submitAgentCanvasMedia } from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { loadCanvas } from '@/pages/canvas/services/canvases'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'
import type { components } from '@opengencanvas/contracts'

type Submission = components['schemas']['AgentCanvasSubmission']
export function useAgentCanvasBridge(
  editor: CanvasEditor,
  controller: CanvasSaveController,
  userId: string,
  canvasId: string,
  enabled: boolean,
) {
  const operations = useAgentCanvasOperations(editor, controller, userId, canvasId, enabled)
  const client = useQueryClient()
  const { approveBatch, issues: batchIssues } = useAgentCanvasBatch(
    editor,
    controller,
    userId,
    canvasId,
  )
  const processing = useRef(new Set<string>())
  const paused = useRef(new Set<string>())
  const [error, setError] = useState('')
  const [mediaIssues, setMediaIssues] = useState<Record<string, string>>({})
  const query = useQuery({
    queryKey: ['agent-canvas-media', userId, canvasId],
    queryFn: ({ signal }) => getAgentCanvasMedia(canvasId, signal),
    enabled,
    retry: false,
    refetchInterval: 1500,
  })
  const key = useCallback(
    (id: string) => `opengencanvas:canvas-agent:${userId}:${canvasId}:${id}`,
    [userId, canvasId],
  )
  const approve = useCallback(
    async (request: AgentMediaRequest, explicit = false) => {
      if (
        !request.canvasNodeId ||
        request.canvasId !== canvasId ||
        processing.current.has(request.id)
      )
        return
      const nodeID = request.canvasNodeId
      if (!explicit && paused.current.has(request.id)) return
      processing.current.add(request.id)
      let receipt: Submission | undefined
      try {
        const initial = editor.read()
        if (
          !initial.writable ||
          !initial.nodes.some((node) => node.id === nodeID && node.type === request.kind)
        )
          throw new Error(agentMessages.canvasOperation.batchNodeUnavailable)
        const raw = sessionStorage.getItem(key(request.id))
        if (raw) {
          validateCanvasReplay(editor, request, nodeID)
          if (!explicit) {
            paused.current.add(request.id)
            const message = agentMessages.canvasOperation.resultUnconfirmed
            setMediaIssues((current) => ({ ...current, [request.id]: message }))
            return
          }
          receipt = JSON.parse(raw) as Submission
        } else {
          const state = editor.read()
          const node = state.nodes.find((n) => n.id === nodeID)
          const model = state.catalog.find((m) => m.id === request.modelId)
          if (!state.writable || !node || node.type !== request.kind)
            throw new Error(agentMessages.canvasOperation.batchNodeUnavailable)
          if (
            !model ||
            !node.data.generation ||
            model.revision !== request.modelRevision ||
            node.data.generation.modelId !== model.id ||
            node.data.generation.templateRevision !== model.revision ||
            node.data.result ||
            editor.images.read().nodeTasks[nodeID]
          )
            throw new Error(agentMessages.canvasOperation.batchNodeChanged)
          const expected = request.parameters
          if (!request.canvasOperationId && node.data.prompt === '') {
            const defaults = selectModel(undefined, model).parameters
            if (!sameParameters(node.data.generation.parameters, defaults))
              throw new Error(agentMessages.canvasOperation.batchParametersChanged)
            for (const [name, value] of Object.entries(expected))
              editor.commands.setParameter(nodeID, name, value)
            editor.commands.edit(nodeID, request.prompt)
          } else if (
            node.data.prompt !== request.prompt ||
            !sameParameters(node.data.generation.parameters, expected)
          ) {
            throw new Error(agentMessages.canvasOperation.batchContentChanged)
          }
          const scope = await controller.beforeOperation()
          const latest = editor.read()
          const input = imageInput(
            latest,
            latest.catalog,
            nodeID,
            'generate',
            request.styleReferenceAssetIds,
          )
          if (
            !latest.writable ||
            input.prompt !== request.prompt ||
            input.modelId !== request.modelId ||
            input.templateRevision !== request.modelRevision ||
            !sameParameters(input.parameters, expected) ||
            (request.canvasOperationId
              ? JSON.stringify(input.inputAssetIds) !== JSON.stringify(request.inputAssetIds ?? [])
              : input.inputAssetIds.length !== 1)
          )
            throw new Error(agentMessages.canvasOperation.batchSubmitContentChanged)
          receipt = {
            revision: request.revision,
            canvasRevision: scope.canvasRevision,
            sessionId: scope.sessionId,
            leaseGeneration: scope.leaseGeneration,
          }
          sessionStorage.setItem(key(request.id), JSON.stringify(receipt))
        }
        const accepted = await submitAgentCanvasMedia(request.id, receipt, canvasId)
        sessionStorage.removeItem(key(request.id))
        paused.current.delete(request.id)
        setMediaIssues((current) => {
          const next = { ...current }
          delete next[request.id]
          return next
        })
        if (
          accepted.generation &&
          editor.read().writable &&
          editor.read().nodes.some((n) => n.id === nodeID) &&
          !editor.images.read().nodeTasks[nodeID]
        )
          editor.images.acceptTask(nodeID, accepted.generation)
        setError('')
        await Promise.all([
          client.invalidateQueries({ queryKey: ['agent-canvas-media', userId, canvasId] }),
          client.invalidateQueries({ queryKey: ['agent-media', userId, request.sessionId] }),
        ])
      } catch (e) {
        paused.current.add(request.id)
        if (e instanceof APIError && e.status < 500) sessionStorage.removeItem(key(request.id))
        await controller.rejectExternalWrite(e)
        const message = e instanceof Error ? e.message : agentMessages.submission.failed
        setMediaIssues((current) => ({ ...current, [request.id]: message }))
        throw e
      } finally {
        processing.current.delete(request.id)
      }
    },
    [canvasId, client, controller, editor, key, userId],
  )
  useEffect(() => {
    if (!enabled || query.isError) return
    const groups = new Map<number, AgentMediaRequest[]>()
    for (const request of query.data?.requests ?? []) {
      const group = groups.get(request.stepId) ?? []
      group.push(request)
      groups.set(request.stepId, group)
    }
    for (const group of groups.values()) {
      if (
        group.length > 1 &&
        group.every(
          (r) =>
            r.status === 'pending' &&
            r.permissionMode === 'automatic' &&
            (!r.canvasOperationId || operations.applied.has(r.canvasOperationId)),
        ) &&
        editor.read().writable
      )
        void approveBatch(group).catch(() => {})
    }
    for (const request of query.data?.requests ?? []) {
      if (!request.canvasNodeId) continue
      if (request.canvasOperationId && !operations.applied.has(request.canvasOperationId)) continue
      if (request.status === 'approved' && request.generation) {
        sessionStorage.removeItem(key(request.id))
        paused.current.delete(request.id)
        setMediaIssues((current) => {
          if (!Object.hasOwn(current, request.id)) return current
          const next = { ...current }
          delete next[request.id]
          return next
        })
        const existing = editor.images.read().nodeTasks[request.canvasNodeId]
        if (
          !existing &&
          editor.read().writable &&
          editor.read().nodes.some((node) => node.id === request.canvasNodeId) &&
          !processing.current.has(request.id)
        ) {
          processing.current.add(request.id)
          void loadCanvas(canvasId)
            .then((doc) => {
              const authoritative = doc.nodes.find((node) => node.id === request.canvasNodeId)
              if (
                authoritative?.taskId === request.generation?.id &&
                editor.read().writable &&
                editor.read().nodes.some((node) => node.id === request.canvasNodeId) &&
                !editor.images.read().nodeTasks[request.canvasNodeId!]
              )
                editor.images.acceptTask(request.canvasNodeId!, request.generation!)
            })
            .catch(() => {
              setError(agentMessages.canvasOperation.batchReadFailed)
            })
            .finally(() => {
              processing.current.delete(request.id)
            })
        }
      } else if (
        request.status === 'pending' &&
        groups.get(request.stepId)?.length === 1 &&
        request.permissionMode === 'automatic' &&
        editor.read().writable
      ) {
        void approve(request).catch(() => {})
      }
    }
  }, [
    approve,
    approveBatch,
    canvasId,
    editor,
    enabled,
    key,
    query.data,
    query.isError,
    operations.applied,
  ])
  return {
    approve,
    approveBatch: approveBatch,
    error: error || Object.values(mediaIssues)[0] || operations.error,
    mediaIssues: {
      ...Object.fromEntries(
        Object.entries(batchIssues).filter(([id]) =>
          query.data?.requests.some((r) => r.id === id && r.status === 'pending'),
        ),
      ),
      ...mediaIssues,
    },
    query,
    mediaRequests: query.data?.requests,
    decideOperation: operations.decide,
  }
}
