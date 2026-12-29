import { useCallback, useEffect, useRef } from 'react'
import { hashKey, useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { APIError } from '@opengencanvas/client/services/api/auth'
import {
  createAudioTask,
  listAudioTasks,
  createImageTask,
  listImageTasks,
  createVideoTask,
  listVideoTasks,
} from '@/services/api/image-generation'
import {
  imageInput,
  isActiveTask,
  type CanvasMediaQuote,
} from '@/pages/canvas/editor/image/generation'
import { mergeTasks } from '@/pages/canvas/editor/image/task-cache'
import type { ImageTaskInput } from '@opengencanvas/client/types/image-generation'
import type { createCanvasEditor } from '@/pages/canvas/editor/editor'

export function useImageGeneration(
  store: ReturnType<typeof createCanvasEditor>,
  beforeGenerate?: (
    nodeId: string,
  ) => Promise<
    Pick<
      ImageTaskInput,
      'canvasId' | 'canvasRevision' | 'sessionId' | 'leaseGeneration' | 'scopeId'
    >
  >,
) {
  const nodeTasks = useStore(store.images.state, (s) => s.nodeTasks)
  const scopeId = useStore(store.session, (s) => s.scopeId)
  const ids = [...new Set(Object.values(nodeTasks))].sort()
  const requests = useRef(new Set<string>())
  const query = useQuery(
    {
      queryKey: [...store.images.tasksKey, scopeId],
      enabled: !!scopeId,
      queryFn: async () => {
        const batches = await Promise.all([
          listImageTasks(undefined, scopeId),
          listVideoTasks(undefined, scopeId),
          listAudioTasks(undefined, scopeId),
        ])
        const recent = { tasks: batches.flatMap((batch) => batch.tasks) }
        const current = store.images.read().tasks
        const missing = ids.filter(
          (id) =>
            !recent.tasks.some((t) => t.id === id) && (!current[id] || isActiveTask(current[id])),
        )
        const extra = await Promise.all(
          Array.from({ length: Math.ceil(missing.length / 50) }, (_, index) =>
            Promise.all([
              listImageTasks(missing.slice(index * 50, (index + 1) * 50), scopeId),
              listVideoTasks(missing.slice(index * 50, (index + 1) * 50), scopeId),
              listAudioTasks(missing.slice(index * 50, (index + 1) * 50), scopeId),
            ]).then((batches) => ({ tasks: batches.flatMap((batch) => batch.tasks) })),
          ),
        )
        return mergeTasks(store.images.read().tasks, [
          ...recent.tasks,
          ...extra.flatMap((batch) => batch.tasks),
        ])
      },
      refetchInterval: (q) => (Object.values(q.state.data ?? {}).some(isActiveTask) ? 2000 : 10000),
      retry: false,
    },
    store.queryClient,
  )
  useEffect(() => {
    if (query.data) store.images.receiveTasks(Object.values(query.data))
  }, [query.data, store, nodeTasks])

  const refetch = query.refetch
  const bindingKey = ids.join(',')
  useEffect(() => {
    if (scopeId) void refetch()
  }, [bindingKey, refetch, scopeId])
  const submit = useCallback(
    async (id: string, quote?: CanvasMediaQuote) => {
      const state = { ...store.read(), ...store.images.read() }
      if (
        !state.writable ||
        !state.nodes.some(
          (node) =>
            node.id === id &&
            (node.type === 'image' || node.type === 'video' || node.type === 'audio'),
        ) ||
        requests.current.has(id) ||
        state.submissions[id]?.pending ||
        isActiveTask(state.tasks[state.nodeTasks[id]])
      )
        return
      const previous = state.submissions[id]
      let input: ImageTaskInput
      try {
        input = previous?.retryable
          ? previous.input
          : { ...imageInput(state, state.catalog, id), requestId: crypto.randomUUID() }
      } catch {
        return
      }
      requests.current.add(id)
      store.images.setSubmission(id, { input, pending: true })
      let attempted = false
      try {
        const scope = await beforeGenerate?.(id)
        if (!previous?.retryable) {
          const latest = store.read()
          const current = imageInput(latest, latest.catalog, id)
          if (quote) {
            if (quote.expiresAt && !(Date.parse(quote.expiresAt) > Date.now()))
              throw new Error('报价已过期，请核对新报价后重新生成')
            if (
              quote.scopeId !== (scope?.scopeId ?? store.session.getState().scopeId) ||
              hashKey([quote.input]) !== hashKey([current])
            )
              throw new Error('生成输入已改变，请核对新报价后重新生成')
          }
          input = {
            ...current,
            ...(quote ? { quoteId: quote.id } : {}),
            requestId: input.requestId,
            ...scope,
          }
          store.images.setSubmission(id, { input, pending: true })
        }
        attempted = true
        const kind = state.nodes.find((node) => node.id === id)?.type
        const task = await (kind === 'audio'
          ? createAudioTask(input)
          : kind === 'video'
            ? createVideoTask(input)
            : createImageTask(input))
        store.images.acceptTask(id, task, input.collaboration?.nodes[id])
        void refetch()
      } catch (e) {
        if (e instanceof APIError && e.code === 'model_configuration_changed')
          void store.queryClient.invalidateQueries({ queryKey: store.modelsKey })
        store.images.setSubmission(id, {
          input,
          pending: false,
          error: e instanceof Error ? e.message : '提交失败',
          errorCode: attempted && e instanceof APIError ? e.code : undefined,
          quotedAmount: previous?.retryable ? previous.quotedAmount : quote?.amount,
          retryable: attempted && (!(e instanceof APIError) || e.status >= 500),
        })
      } finally {
        // A bound quote belongs to one submission, including all retries of its frozen body.
        if (quote || input.quoteId)
          void store.queryClient.resetQueries({ queryKey: ['canvas-generation-estimate', id] })
        requests.current.delete(id)
      }
    },
    [store, beforeGenerate, refetch],
  )
  return { query, submit }
}
