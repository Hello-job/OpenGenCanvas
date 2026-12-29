import { agentMessages } from '@/i18n/messages/agent'
import { useCallback, useEffect, useRef, useState } from 'react'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { getAgentRequest, submitAgentRun } from '@/pages/agent/services/agent'
import {
  acceptanceUnknown,
  pendingAgentKey,
  readPendingAgent,
} from '@/pages/agent/session/submission'
import type { AgentInput, AgentRun, AgentPromptPart } from '@opengencanvas/client/types/agent'
import { renderAgentPrompt, agentImages, validAgentImageOrder } from '@/pages/agent/utils/composer'

export function useAgentSubmission(
  userId: string,
  onAccepted: (run: AgentRun) => Promise<void>,
  canvasId?: string,
  initialDraft?: Pick<AgentInput, 'text' | 'parts' | 'imageOrder'>,
) {
  const [draft, setDraft] = useState<{
    text: string
    parts?: AgentPromptPart[]
    imageOrder?: string[]
  }>(() => ({
    text: initialDraft?.text ?? '',
    parts: initialDraft?.parts,
    imageOrder: initialDraft?.imageOrder,
  }))
  const setText = (text: string) => setDraft({ text })
  const setParts = (parts: AgentPromptPart[]) =>
    setDraft((current) => {
      const imageOrder = agentImages(parts, current.imageOrder).map((image) => image.assetId)
      return {
        text: renderAgentPrompt(parts, imageOrder),
        parts: parts.some((part) => part.type !== 'text') ? parts : undefined,
        imageOrder: imageOrder.length ? imageOrder : undefined,
      }
    })
  const setImageOrder = (imageOrder: string[]) =>
    setDraft((current) => {
      // Plain text drafts have no structured parts. Clearing their image order
      // must preserve the text, including while deleting the final attachment.
      if (!current.parts || !validAgentImageOrder(current.parts, imageOrder)) return current
      if (JSON.stringify(current.imageOrder) === JSON.stringify(imageOrder)) return current
      return { ...current, imageOrder, text: renderAgentPrompt(current.parts ?? [], imageOrder) }
    })
  const [pending, setPending] = useState<AgentInput | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | APIError>('')
  const [recovery, setRecovery] = useState<'missing' | 'unavailable' | null>(null)
  const lock = useRef(false)
  const onAcceptedRef = useRef(onAccepted)
  useEffect(() => {
    onAcceptedRef.current = onAccepted
  }, [onAccepted])
  const accepted = useCallback(
    async (input: AgentInput, run: AgentRun, onResent?: (run: AgentRun) => Promise<void>) => {
      sessionStorage.removeItem(pendingAgentKey(userId, canvasId))
      setPending(null)
      setRecovery(null)
      setError('')
      // A resend belongs to an existing turn and must leave the composer untouched.
      if (onResent) return onResent(run)
      setDraft((current) =>
        current.text === input.text &&
        JSON.stringify(current.parts) === JSON.stringify(input.parts) &&
        JSON.stringify(current.imageOrder) === JSON.stringify(input.imageOrder)
          ? { text: '' }
          : current,
      )
      await onAcceptedRef.current(run)
    },
    [userId, canvasId],
  )

  useEffect(() => {
    let disposed = false
    async function restore() {
      setReady(false)
      setError('')
      setRecovery(null)
      try {
        const input = readPendingAgent(sessionStorage, userId, canvasId)
        if (!input) {
          if (!disposed) {
            setPending(null)
            setReady(true)
          }
          return
        }
        if (canvasId) {
          const legacy = sessionStorage.getItem(pendingAgentKey(userId))
          if (legacy === JSON.stringify(input)) {
            sessionStorage.setItem(pendingAgentKey(userId, canvasId), legacy)
            sessionStorage.removeItem(pendingAgentKey(userId))
          }
        }
        setPending(input)
        setDraft({ text: input.text, parts: input.parts, imageOrder: input.imageOrder })
        try {
          const result = await getAgentRequest(input.requestId, canvasId)
          if (!disposed) await accepted(input, result.run)
        } catch (e) {
          if (!disposed)
            setRecovery(e instanceof APIError && e.status === 404 ? 'missing' : 'unavailable')
        }
      } catch (e) {
        if (!disposed)
          setError(e instanceof Error ? e.message : agentMessages.submission.recoveryFailed)
        return
      }
      if (!disposed) setReady(true)
    }
    void restore()
    return () => {
      disposed = true
    }
    // Recover only on mount/account change. A parent's callback identity can
    // change during the POST; querying then would mistake an uncommitted run
    // for a missing request and leave a false warning after successful acceptance.
  }, [accepted, userId, canvasId])

  async function send(input: AgentInput, onResent?: (run: AgentRun) => Promise<void>) {
    if (lock.current) return
    const inputCanvas =
      input.mediaOptions?.context?.canvasId ?? input.mediaOptions?.canvas?.canvasId
    if (inputCanvas !== canvasId) {
      setError(agentMessages.submission.conversationMismatch)
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    setRecovery(null)
    let run: AgentRun | undefined
    try {
      // Storage failure prevents a new POST; don't accept an unrecoverable billable submission.
      sessionStorage.setItem(pendingAgentKey(userId, canvasId), JSON.stringify(input))
      setPending(input)
      if (pending) {
        try {
          run = (await getAgentRequest(input.requestId, canvasId)).run
        } catch (e) {
          if (!(e instanceof APIError && e.status === 404)) throw e
        }
      }
      run ??= await submitAgentRun(input)
    } catch (e) {
      if (!acceptanceUnknown(e)) {
        sessionStorage.removeItem(pendingAgentKey(userId, canvasId))
        setPending(null)
      }
      setError(
        acceptanceUnknown(e)
          ? agentMessages.submission.resultUnconfirmed
          : e instanceof APIError
            ? e
            : agentMessages.submission.failed,
      )
    }
    if (run) {
      try {
        await accepted(input, run, onResent)
      } catch {
        setError(agentMessages.submission.acceptedRecoveryFailed)
      }
    }
    lock.current = false
    setBusy(false)
  }
  return {
    ...draft,
    setText,
    setParts,
    setImageOrder,
    pending,
    ready,
    busy,
    error: error instanceof APIError ? error.message : error,
    errorCode: error instanceof APIError ? error.code : undefined,
    recovery,
    setError,
    send,
  }
}
