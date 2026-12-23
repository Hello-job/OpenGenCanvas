import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getVideoToolInput, getVideoToolTask } from '../services/video-tool'
import { requestMediaTaskAction } from '@/services/api/media-task-actions'
import { isMediaTaskActionActive } from '@/lib/media/task-actions'
import { imageToolTaskActive } from '@/lib/image-tool/generation'
import type { VideoToolReuse, VideoToolTask } from '@/types/video-tool'

export function useVideoToolDetail(
  userId: string,
  scopeId: string,
  initialTask: VideoToolTask,
  onReuse: (input: VideoToolReuse) => void,
  onClose: () => void,
) {
  const key = ['video-tool-detail', userId, scopeId, initialTask.id]
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getVideoToolTask(scopeId, initialTask.id, signal),
    initialData: initialTask,
    retry: false,
    refetchOnMount: 'always',
    refetchInterval: (state) =>
      state.state.data && imageToolTaskActive(state.state.data) ? 2000 : 15000,
  })
  const [action, setAction] = useState<'reuse' | 'cancel' | 'recover' | null>(null)
  const [error, setError] = useState('')
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])

  async function reuse() {
    if (current.current || query.isError) return
    const controller = new AbortController()
    current.current = controller
    setAction('reuse')
    setError('')
    try {
      const input = await getVideoToolInput(scopeId, initialTask.id, controller.signal)
      if (!controller.signal.aborted) {
        onReuse(input)
        onClose()
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '操作失败')
    } finally {
      if (!controller.signal.aborted) setAction(null)
      current.current = null
    }
  }
  async function changeTask(operation: 'cancel' | 'recover') {
    if (current.current || query.isError || isMediaTaskActionActive(query.data.mediaAction)) return
    if (operation === 'cancel' ? !query.data.canCancel : !query.data.canRecover) return
    const controller = new AbortController()
    current.current = controller
    setAction(operation)
    setError('')
    try {
      const result = await requestMediaTaskAction(initialTask.id, operation, controller.signal)
      if (controller.signal.aborted) return
      await queryClient.cancelQueries({ queryKey: key })
      queryClient.setQueryData<VideoToolTask>(
        key,
        (prior) => prior && { ...prior, mediaAction: result, canCancel: false, canRecover: false },
      )
      await query.refetch()
      if (controller.signal.aborted) return
      await queryClient.invalidateQueries({ queryKey: ['video-tool', userId, scopeId, 'tasks'] })
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '操作失败')
    } finally {
      if (!controller.signal.aborted) setAction(null)
      current.current = null
    }
  }

  return { task: query.data, readError: query.error?.message, error, action, reuse, changeTask }
}
