import { teamsMessages } from '@/i18n/messages/teams'
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { APIError } from '@opengencanvas/client/services/api/auth'

export function useTeamAction(userId: string) {
  const client = useQueryClient()
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  async function run<T>(work: () => Promise<T>, done?: (result: T) => void | Promise<void>) {
    if (pending.current || conflict) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await work()
      await client.invalidateQueries({ queryKey: ['teams', userId] })
      await done?.(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : teamsMessages.operationFailed)
      if (cause instanceof APIError && cause.status === 409) setConflict(true)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  async function reload() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      await client.refetchQueries({ queryKey: ['teams', userId] }, { throwOnError: true })
      setError('')
      setConflict(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : teamsMessages.readFailed)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { run, reload, busy, error, conflict }
}
