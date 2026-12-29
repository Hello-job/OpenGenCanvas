import { integrationsMessages } from '@/i18n/messages/integrations'
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { components } from '@opengencanvas/contracts'
import {
  beginFeishuSetup,
  cancelFeishuSetup,
  pollFeishuSetup,
} from '@/pages/integrations/services/integrations'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'

type Setup = components['schemas']['FeishuSetup']
type Step = Setup['step']

function verificationURL(flow: Setup) {
  if (!flow.verificationUrl) throw new Error(integrationsMessages.connectionNotReady)
  const url = new URL(flow.verificationUrl)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (flow.step === 'application'
      ? url.host !== 'open.feishu.cn' || url.pathname !== '/page/cli'
      : url.host !== 'accounts.feishu.cn')
  )
    throw new Error(integrationsMessages.invalidConnectionUrl)
  return url.href
}

export function useFeishuSetup(userId: string, restored?: Setup) {
  const client = useQueryClient()
  const [flow, setFlow] = useState<Setup | undefined>(restored)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const owner = useRef(userId)
  const popup = useRef<Window | null>(null)
  const operation = useRef<AbortController | null>(null)
  const attempt = useRef<{ requestId: string; step: Step } | null>(null)
  const refresh = () => client.invalidateQueries({ queryKey: ['feishu-connection', userId] })
  const closePopup = () => {
    try {
      popup.current?.close()
    } catch {
      /* A provider may sever the opener. */
    }
    popup.current = null
  }
  useEffect(() => {
    owner.current = userId
    return () => {
      owner.current = ''
      operation.current?.abort()
      operation.current = null
      try {
        popup.current?.close()
      } catch {
        /* The origin may have changed. */
      }
      popup.current = null
    }
  }, [userId])
  useEffect(() => {
    if (restored) setFlow((current) => current ?? restored)
  }, [restored])

  useEffect(() => {
    if (!flow || flow.state !== 'pending' || error) return
    const controller = new AbortController()
    const timer = window.setTimeout(
      async () => {
        if (owner.current !== userId || operation.current) return
        operation.current = controller
        let applicationComplete = false
        try {
          let next = await pollFeishuSetup(flow.requestId, controller.signal)
          if (owner.current !== userId || controller.signal.aborted) return
          if (
            next.state === 'complete' &&
            next.step === 'application' &&
            next.userAuthorizationRequired !== false
          ) {
            applicationComplete = true
            // Leave the provider's creation page intact. Authorization opens only
            // after the user explicitly continues from the second step.
            popup.current = null
            setBusy(true)
            attempt.current ??= { requestId: crypto.randomUUID(), step: 'authorization' }
            next = await beginFeishuSetup(attempt.current, controller.signal)
            if (owner.current !== userId || controller.signal.aborted) return
            attempt.current = null
            await client.invalidateQueries({ queryKey: ['feishu-connection', userId] })
            if (owner.current !== userId || controller.signal.aborted) return
          }
          setFlow(next)
          if (next.state !== 'pending') {
            try {
              popup.current?.close()
            } catch {
              /* Completion is verified by the API. */
            }
            popup.current = null
            if (next.state === 'failed')
              setError(apiErrorMessage(next.errorCode ?? 'feishu_setup_expired'))
            await client.invalidateQueries({ queryKey: ['feishu-connection', userId] })
          }
        } catch (cause) {
          if (owner.current === userId && !controller.signal.aborted) {
            setError(
              cause instanceof Error ? cause.message : integrationsMessages.readConnectionFailed,
            )
            if (applicationComplete) {
              setFlow({ ...flow, state: 'complete' })
              await client.invalidateQueries({ queryKey: ['feishu-connection', userId] })
            }
          }
        } finally {
          if (operation.current === controller) operation.current = null
          if (owner.current === userId) setBusy(false)
        }
      },
      Math.max(flow.pollAfterMs, 1000),
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
      if (operation.current === controller) operation.current = null
    }
  }, [client, userId, flow, error])

  async function connect(step: Step) {
    if (flow?.state === 'pending' && flow.step === step) {
      setError('')
      if (new Date(flow.expiresAt).getTime() <= Date.now()) {
        setFlow({ ...flow, state: 'failed' })
        setError(integrationsMessages.connectionExpired)
        return
      }
      try {
        if (popup.current && !popup.current.closed) {
          popup.current.focus()
          return
        }
        popup.current = window.open(verificationURL(flow), '_blank', 'popup,width=600,height=760')
        if (!popup.current) throw new Error(integrationsMessages.allowAuthorizationPopup)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : integrationsMessages.openFeishuFailed)
      }
      return
    }
    if (operation.current) return
    setError('')
    const child = window.open('', '_blank', 'popup,width=600,height=760')
    if (!child) {
      setError(integrationsMessages.allowAuthorizationPopup)
      return
    }
    popup.current = child
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    if (attempt.current?.step !== step) attempt.current = { requestId: crypto.randomUUID(), step }
    try {
      const next = await beginFeishuSetup(attempt.current, controller.signal)
      if (owner.current !== userId || controller.signal.aborted) return
      setFlow(next)
      attempt.current = null
      if (next.state === 'pending' && next.verificationUrl)
        child.location.replace(verificationURL(next))
      else {
        closePopup()
        if (next.state === 'failed')
          setError(apiErrorMessage(next.errorCode ?? 'feishu_unavailable'))
        await refresh()
      }
    } catch (cause) {
      child.close()
      if (owner.current === userId && !controller.signal.aborted)
        setError(cause instanceof Error ? cause.message : integrationsMessages.connectFailed)
    } finally {
      if (operation.current === controller) operation.current = null
      if (owner.current === userId) setBusy(false)
    }
  }

  async function cancel() {
    if (!flow || busy) return
    operation.current?.abort()
    operation.current = null
    setBusy(true)
    try {
      await cancelFeishuSetup(flow.requestId)
      if (owner.current !== userId) return
      closePopup()
      setFlow(undefined)
      setError('')
      attempt.current = null
      await refresh()
    } catch (cause) {
      if (owner.current === userId)
        setError(cause instanceof Error ? cause.message : integrationsMessages.cancelFailed)
    } finally {
      if (owner.current === userId) setBusy(false)
    }
  }
  return { flow, busy, error, connect, cancel, active: flow?.state === 'pending' }
}
