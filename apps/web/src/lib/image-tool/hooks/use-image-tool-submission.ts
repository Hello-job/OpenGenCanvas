import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { createImageToolTasks, getImageToolRequest } from '../services/image-tool'
import { readImageToolPending } from '@/lib/image-tool/generation'
import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import type { ImageToolBatch, ImageToolInput } from '@opengencanvas/client/types/image-tool'

export function useImageToolSubmission(
  userId: string,
  scopeId: string,
  productSet: boolean | ProductTool = false,
  pendingContext?: string,
) {
  const client = useQueryClient()
  const key = `opengencanvas:${pendingContext ?? (typeof productSet === 'string' ? productSet : productSet ? 'product-set' : 'image-tool')}:pending:${userId}:${scopeId}`
  const [result, setResult] = useState<ImageToolBatch>()
  const [pending, setPending] = useState<ImageToolInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [retryable, setRetryable] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const lock = useRef(false)

  const accepted = useCallback(() => {
    sessionStorage.removeItem(key)
    setPending(null)
    setRetryable(false)
    setError('')
    setConflict(false)
    void client.invalidateQueries({ queryKey: ['image-tool', userId, scopeId] })
  }, [client, key, scopeId, userId])

  const reconcile = useCallback(
    async (input: ImageToolInput) => {
      if (lock.current) return
      lock.current = true
      setBusy(true)
      setRetryable(false)
      try {
        const batch = await getImageToolRequest(scopeId, input.requestId)
        setResult(batch)
        accepted()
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
      const input = readImageToolPending(key, scopeId)
      setPending(input)
      if (input) {
        void reconcile(input)
      }
      setReady(true)
    } catch {
      setError('无法读取待核对请求，请检查浏览器存储')
    }
  }, [key, scopeId, reconcile])

  const submit = async (input: ImageToolInput) => {
    if (lock.current || !ready || (pending && pending.requestId !== input.requestId)) return
    lock.current = true
    setBusy(true)
    setRetryable(false)
    setError('')
    setConflict(false)
    let attempted = false
    try {
      sessionStorage.setItem(key, JSON.stringify(input))
      setPending(input)
      attempted = true
      const batch = await createImageToolTasks(input)
      setResult(batch)
      accepted()
      return batch
    } catch (cause) {
      setConflict(cause instanceof APIError && cause.code === 'image_request_conflict')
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
        void client.invalidateQueries({ queryKey: ['ecommerce-tool-models'] })
        void client.invalidateQueries({ queryKey: ['image-tool-models'] })
        void client.invalidateQueries({ queryKey: ['image-tool-styles'] })
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return {
    result,
    pending,
    busy,
    ready,
    retryable,
    error,
    conflict,
    submit,
    reconcile,
    clearConflict: () => {
      setConflict(false)
      setError('')
    },
  }
}
