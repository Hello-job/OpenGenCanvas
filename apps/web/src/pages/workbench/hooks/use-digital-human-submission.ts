import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { createDigitalHumanTask, getDigitalHumanRequest } from '@/services/api/digital-human'

type Input = Parameters<typeof createDigitalHumanTask>[0]
type Task = Awaited<ReturnType<typeof createDigitalHumanTask>>

export function useDigitalHumanSubmission(userId: string, scopeId: string) {
  const key = 'opengencanvas:digital-human:pending:' + userId + ':' + scopeId
  const client = useQueryClient()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Input>()
  const [retryable, setRetryable] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Task>()
  const lock = useRef(false)
  const accept = useCallback(
    (task: Task) => {
      setResult(task)
      setPending(undefined)
      setRetryable(false)
      setError('')
      sessionStorage.removeItem(key)
      void client.invalidateQueries({ queryKey: ['digital-human-tasks', userId, scopeId] })
    },
    [client, key, userId, scopeId],
  )
  const check = useCallback(
    async (input: Input) => {
      if (lock.current) return
      lock.current = true
      setBusy(true)
      setRetryable(false)
      try {
        accept(await getDigitalHumanRequest(scopeId, input.requestId))
      } catch (cause) {
        const missing = cause instanceof APIError && cause.status === 404
        setRetryable(missing)
        setError(
          missing
            ? '尚未查到已接受任务，可以重试原请求。'
            : cause instanceof Error
              ? cause.message
              : '核对任务失败',
        )
      } finally {
        lock.current = false
        setBusy(false)
      }
    },
    [accept, scopeId],
  )
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(key)
      if (saved) {
        const input = JSON.parse(saved) as Input
        if (
          !input ||
          input.scopeId !== scopeId ||
          typeof input.requestId !== 'string' ||
          !input.requestId ||
          typeof input.modelId !== 'string' ||
          !input.modelId ||
          typeof input.templateRevision !== 'string' ||
          typeof input.imageAssetId !== 'string' ||
          !input.imageAssetId ||
          !input.parameters ||
          typeof input.parameters !== 'object' ||
          (input.audioAssetId
            ? typeof input.audioAssetId !== 'string' ||
              input.text !== undefined ||
              input.voice !== undefined
            : typeof input.text !== 'string' || !input.text.trim())
        )
          throw new Error('存储的请求无效')
        setPending(input)
        void check(input)
      }
      setReady(true)
    } catch {
      setError('无法恢复待核对的数字人请求，请检查浏览器存储。')
    }
  }, [check, key, scopeId])
  async function submit(input: Input) {
    if (lock.current || !ready || (pending && (input !== pending || !retryable))) return
    lock.current = true
    setBusy(true)
    setError('')
    setRetryable(false)
    let posted = false
    try {
      sessionStorage.setItem(key, JSON.stringify(input))
      setPending(input)
      posted = true
      accept(await createDigitalHumanTask(input))
    } catch (cause) {
      const known = cause instanceof APIError && cause.status < 500
      if (known) {
        sessionStorage.removeItem(key)
        setPending(undefined)
        if (cause.status === 409)
          void client.invalidateQueries({ queryKey: ['digital-human-options', userId] })
      }
      setError(
        posted && !known
          ? '提交结果待核对，请先核对原请求。'
          : cause instanceof Error
            ? cause.message
            : '任务提交失败',
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { ready, busy, pending, retryable, error, result, submit, check }
}
