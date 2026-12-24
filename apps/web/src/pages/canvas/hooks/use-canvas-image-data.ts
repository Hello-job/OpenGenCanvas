import { skipToken, useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useEffect, useMemo, useState } from 'react'
import { billing } from '@/i18n/messages/billing'
import { estimateOutputs } from '@/services/api/media-estimates'
import { formatCredits } from '@openmera/client/lib/credits/amount'
import { deferredQuoteLabel } from '@openmera/client/lib/credits/execution'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { ModelTemplate } from '@openmera/client/lib/models/parameters'
import type { ImageTask } from '@openmera/client/types/image-generation'
import { canvasEstimateRequest, imageInput } from '@/pages/canvas/editor/image/generation'

const emptyTasks: Record<string, ImageTask> = {}
export function useImageTasks(editor: CanvasEditor) {
  return (
    useQuery<Record<string, ImageTask>>(
      { queryKey: editor.images.tasksKey, queryFn: skipToken, enabled: false },
      editor.queryClient,
    ).data ?? emptyTasks
  )
}
export function useImageNodeTask(editor: CanvasEditor, id: string) {
  const taskId = useStore(editor.images.state, (s) => s.nodeTasks[id])
  return useQuery(
    {
      queryKey: editor.images.tasksKey,
      queryFn: skipToken,
      enabled: false,
      select: (tasks: Record<string, ImageTask>) => tasks[taskId],
    },
    editor.queryClient,
  ).data
}
export function useCanvasGenerationPrice(
  editor: CanvasEditor,
  id: string,
  catalog: ModelTemplate[],
  enabled: boolean,
  options: { count?: number; bindSingle?: boolean } = {},
) {
  const { count = 1, bindSingle = false } = options
  const [draftId, rotateRequest] = useState(() => crypto.randomUUID())
  const savedId = useStore(
    editor.document,
    (s) => s.nodes.find((n) => n.id === id)?.data.imageBatch?.requestId,
  )
  const mediaRequestId = savedId ?? draftId
  // Only this node and incoming sources participate. Unrelated edits keep the selection identical.
  const inputs = useStore(
    editor.document,
    useShallow((s) => {
      const incoming = s.edges.filter((edge) => edge.target === id)
      const ids = new Set([id, ...incoming.map((edge) => edge.source)])
      return [...s.nodes.filter((node) => ids.has(node.id)), ...incoming]
    }),
  )
  const draft = useMemo(() => {
    try {
      const input = imageInput(
        {
          nodes: inputs.filter((item) => 'data' in item),
          edges: inputs.filter((item) => 'source' in item),
        },
        catalog,
        id,
        'estimate',
      )
      return { input, blocked: input.prompt ? '' : '请输入提示词' }
    } catch (error) {
      return { blocked: error instanceof Error ? error.message : '请检查生成参数' }
    }
    // inputs carries the exact document dependencies used by imageInput.
  }, [id, catalog, inputs])
  const scopeId = useStore(editor.session, (state) => state.scopeId)
  const [settled, setSettled] = useState<typeof draft>()
  useEffect(() => {
    const timer = setTimeout(() => setSettled(draft), 350)
    return () => clearTimeout(timer)
  }, [draft])
  const preview = useMemo(
    () =>
      enabled && scopeId && draft.input
        ? canvasEstimateRequest(scopeId, draft.input, bindSingle && count === 1)
        : undefined,
    [enabled, scopeId, draft, bindSingle, count],
  )
  const bindQuote = preview?.bindQuote
  const request =
    settled === draft && preview
      ? count > 1
        ? { ...preview, mediaRequestId }
        : bindQuote
          ? { ...preview, draftId }
          : preview
      : undefined
  const quote = useQuery(
    {
      queryKey: ['canvas-generation-estimate', id, request, count],
      queryFn: request ? ({ signal }) => estimateOutputs(request, count, signal) : skipToken,
      retry: false,
      staleTime: 30000,
    },
    editor.queryClient,
  )
  const estimate = request && !quote.isError ? quote.data : undefined
  const expiresAt = estimate?.expiresAt
  useEffect(() => {
    if (!expiresAt || !bindQuote) return
    const remaining = Date.parse(expiresAt) - Date.now()
    if (!Number.isFinite(remaining) || remaining <= 0) return
    const timer = setTimeout(() => rotateRequest(crypto.randomUUID()), remaining)
    return () => clearTimeout(timer)
  }, [expiresAt, bindQuote])
  const total = formatCredits
  const deferred = request && quote.isError ? deferredQuoteLabel(quote.error) : ''
  let cost =
    request && quote.isError
      ? deferred || billing.estimateFailed
      : request && quote.isPending
        ? billing.estimatePending
        : ''
  if (estimate) {
    const prefix = estimate.reserveOnly ? '最多预留' : estimate.imageOutput ? '图片输出约' : '预估'
    cost = `${prefix} ${total(estimate.amount)} 积分`
    if (estimate.reserve && !estimate.reserveOnly)
      cost += ` · 最多预留 ${total(estimate.reserve)} 积分`
  }
  if (estimate && count > 1) cost = count + ' 项合计 ' + cost
  const estimatedCredits = estimate ? total(estimate.reserve ?? estimate.amount) : ''
  const binding =
    bindQuote && draft.input && scopeId && estimate?.quoteId
      ? { id: estimate.quoteId, expiresAt: estimate.expiresAt, scopeId, input: draft.input }
      : undefined
  // Deferred metering is supported by the service. A transport failure cannot
  // silently turn the same draft into a submission without a visible quote.
  const failed = !!request && quote.isError && !deferred
  const waiting = enabled && scopeId && !!draft.input && (!request || quote.isPending)
  const problem = failed ? billing.estimateFailed : ''
  return {
    mediaRequestId,
    rotateRequest,
    blocked: draft.blocked || problem || (waiting ? '正在估价' : ''),
    retryQuote: failed ? () => void quote.refetch() : undefined,
    deferred,
    cost,
    estimatedCredits,
    binding,
  }
}
