import { useEffect, useRef, useState } from 'react'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { mutateCredits } from '@opengencanvas/client/services/api/credits'
import type { CreditMutation } from '@opengencanvas/client/types/credits'
// Journals without a unit suffix may already have committed under the old
// scale. Keep the original request ID until the operator checks the ledger.
export function useCreditJournal(legacyKey: string) {
  const [status, setStatus] = useState<{ key: string; legacyId?: string; error?: string }>()
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(legacyKey)
      if (raw === null) {
        setStatus({ key: legacyKey })
        return
      }
      const value = JSON.parse(raw) as { requestId?: unknown }
      if (typeof value.requestId !== 'string' || !value.requestId) throw new Error()
      setStatus({ key: legacyKey, legacyId: value.requestId })
    } catch {
      setStatus({ key: legacyKey, error: '积分请求恢复失败，请保留此页面并核对流水' })
    }
  }, [legacyKey])
  const current = status?.key === legacyKey ? status : undefined
  function acknowledge() {
    if (!current?.legacyId) return false
    try {
      sessionStorage.removeItem(legacyKey)
      setStatus({ key: legacyKey })
      return true
    } catch {
      setStatus({ ...current, error: '旧版请求记录清除失败' })
      return false
    }
  }
  return {
    key: legacyKey + ':micro',
    ready: !!current && !current.legacyId && !current.error,
    legacyId: current?.legacyId,
    error: current?.error,
    acknowledge,
  }
}

// An unknown response keeps the exact operation across a page refresh. Retrying
// is always an explicit user action; CAS failures require a fresh server read.
export function useCreditTransfer(actor: string, scopeId: string, admin: boolean) {
  const journal = useCreditJournal(`opengencanvas:credit-operation:${actor}:${scopeId}:${admin}`)
  const key = journal.key
  const [pending, setPending] = useState<CreditMutation | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const running = useRef(false)
  useEffect(() => {
    setReady(false)
    setPending(null)
    setConflict(false)
    setError('')
    try {
      const stored = sessionStorage.getItem(key)
      if (stored) {
        const value = JSON.parse(stored) as CreditMutation
        if (
          typeof value.requestId !== 'string' ||
          typeof value.amount !== 'string' ||
          typeof value.reason !== 'string' ||
          !Number.isInteger(value.version)
        )
          throw new Error('积分请求草稿损坏')
        setPending(value)
      }
      setReady(true)
    } catch {
      setError('积分请求恢复失败，请保留此页面并核对流水')
    }
  }, [key])
  async function run(input?: CreditMutation) {
    if (running.current || !ready || !journal.ready || conflict) return false
    const body = pending ?? input
    if (!body) return false
    running.current = true
    setBusy(true)
    setError('')
    try {
      sessionStorage.setItem(key, JSON.stringify(body))
      setPending(body)
      await mutateCredits(scopeId, body, admin)
      sessionStorage.removeItem(key)
      setPending(null)
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败')
      if (
        cause instanceof APIError &&
        ([400, 409, 422].includes(cause.status) ||
          (!pending && [401, 403, 404].includes(cause.status)))
      ) {
        sessionStorage.removeItem(key)
        setPending(null)
        if (cause.status === 409) setConflict(true)
      }
      return false
    } finally {
      setBusy(false)
      running.current = false
    }
  }
  return {
    run,
    pending,
    busy,
    ready: ready && journal.ready,
    journal,
    conflict,
    error: journal.error || error,
    clearConflict: () => {
      setConflict(false)
      setError('')
    },
  }
}
