import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { createVideoToolTask, getVideoToolRequest } from '../services/video-tool'
import { readVideoToolPending } from '@/lib/video-tool/generation'
import type { VideoToolInput, VideoToolTask } from '@/types/video-tool'

export function useVideoToolSubmission(
  userId: string,
  scopeId: string,
  context?: 'marketing' | 'redraw' | 'workbench' | 'retake',
) {
  const client = useQueryClient()
  const key = `opengencanvas:video-tool:pending:${userId}:${scopeId}${context ? ':' + context : ''}`
  const [result, setResult] = useState<VideoToolTask>()
  const [pending, setPending] = useState<VideoToolInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [retryable, setRetryable] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const accepted = useCallback(
    (task: VideoToolTask) => {
      setResult(task)
      sessionStorage.removeItem(key)
      setPending(null)
      setRetryable(false)
      setError('')
      void client.invalidateQueries({ queryKey: ['video-tool', userId, scopeId] })
    },
    [client, key, scopeId, userId],
  )

  const reconcile = useCallback(
    async (input: VideoToolInput) => {
      if (lock.current) return
      lock.current = true
      setBusy(true)
      setRetryable(false)
      try {
        const task = await getVideoToolRequest(scopeId, input.requestId)
        accepted(task)
      } catch (cause) {
        setRetryable(cause instanceof APIError && cause.status === 404)
        setError(
          cause instanceof APIError && cause.status === 404
            ? '尚未查到已接受任务，可使用原请求重试提交'
            : cause instanceof Error
              ? cause.message
              : '核对失败，请重试',
        )
      } finally {
        lock.current = false
        setBusy(false)
      }
    },
    [accepted, scopeId],
  )

  useEffect(() => {
    try {
      const input = readVideoToolPending(key, scopeId)
      if (input) {
        setPending(input)
        void reconcile(input)
      }
      setReady(true)
    } catch {
      setError('无法读取待核对请求，请检查浏览器存储')
    }
  }, [key, scopeId, reconcile])

  const submit = async (input: VideoToolInput) => {
    if (lock.current || !ready || (pending && pending.requestId !== input.requestId)) return
    lock.current = true
    setBusy(true)
    setRetryable(false)
    setError('')
    let attempted = false
    try {
      sessionStorage.setItem(key, JSON.stringify(input))
      setPending(input)
      attempted = true
      const task = await createVideoToolTask(input)
      accepted(task)
      return task
    } catch (cause) {
      const known = cause instanceof APIError && cause.status < 500
      if (known) {
        sessionStorage.removeItem(key)
        setPending(null)
      }
      setError(
        attempted && !known
          ? '提交结果待核对，请先核对任务'
          : cause instanceof Error
            ? cause.message
            : '提交失败',
      )
      if (cause instanceof APIError && cause.status === 409) {
        void client.invalidateQueries({ queryKey: ['video-tool-models'] })
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return { result, pending, busy, ready, retryable, error, submit, reconcile }
}
