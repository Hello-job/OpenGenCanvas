import { requestMediaTaskAction } from '@/services/api/media-task-actions'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getImageToolInput, getImageToolTask, reconcileImageToolTask } from '../services/image-tool'
import { imageToolTaskActive } from '@/lib/image-tool/generation'
import type { ImageToolReuse, ImageToolTask } from '@opengencanvas/client/types/image-tool'

export function useImageToolDetail(
  userId: string,
  scopeId: string,
  initialTask: ImageToolTask,
  onReuse: (input: ImageToolReuse) => void,
  onClose: () => void,
) {
  const client = useQueryClient()
  const key = ['image-tool-detail', userId, scopeId, initialTask.id]
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getImageToolTask(scopeId, initialTask.id, signal),
    initialData: initialTask,
    retry: false,
    refetchOnMount: 'always',
    refetchInterval: (state) =>
      state.state.data && imageToolTaskActive(state.state.data) ? 2000 : 15000,
  })
  const [action, setAction] = useState<'reuse' | 'reconcile' | 'cancel' | null>(null)
  const [error, setError] = useState('')
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])

  async function run(kind: 'reuse' | 'reconcile' | 'cancel') {
    if (current.current || query.isError || (kind === 'cancel' && !query.data.canCancel)) return
    const controller = new AbortController()
    current.current = controller
    setAction(kind)
    setError('')
    try {
      if (kind === 'reuse') {
        const input = await getImageToolInput(scopeId, initialTask.id, controller.signal)
        if (!controller.signal.aborted) {
          onReuse(input)
          onClose()
        }
      } else if (kind === 'cancel') {
        const result = await requestMediaTaskAction(initialTask.id, 'cancel', controller.signal)
        if (!controller.signal.aborted) {
          await client.cancelQueries({ queryKey: key })
          client.setQueryData<ImageToolTask>(
            key,
            (prior) => prior && { ...prior, mediaAction: result, canCancel: false },
          )
          await query.refetch()
          void client.invalidateQueries({ queryKey: ['image-tool', userId, scopeId] })
        }
      } else {
        const task = await reconcileImageToolTask(scopeId, initialTask.id, controller.signal)
        if (!controller.signal.aborted) {
          client.setQueryData(key, task)
          void client.invalidateQueries({ queryKey: ['image-tool', userId, scopeId] })
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '操作失败')
    } finally {
      if (!controller.signal.aborted) setAction(null)
      current.current = null
    }
  }
  return { task: query.data, readError: query.error?.message, error, action, run }
}
