import { useEffect, useRef, useState } from 'react'
import { loginDestination } from '@opengencanvas/client/lib/auth/login-redirect'
import {
  beginGoogle,
  completeGoogle,
  getAuthOptions,
  hasCurrentSession,
} from '@/services/api/google-auth'
import {
  allowGoogleAutoSignIn,
  googleAutoSignInAllowed,
  loadGoogleIdentity,
} from '@opengencanvas/client/lib/auth/google-identity'
import type { GoogleIdentity } from '@opengencanvas/client/types/google-identity'

import { signInError } from '@/lib/auth/sign-in-error'

type Options = {
  mode: 'login' | 'bind' | 'one-tap'
  matchAuthCard?: boolean
  onSuccess?: () => void
  onBusyChange?: (busy: boolean) => void
}

function mountButton(sdk: GoogleIdentity, container: HTMLDivElement, matchAuthCard: boolean) {
  let previousWidth = 0
  let previousTheme: 'outline' | 'outline_dark' | undefined
  const root = document.documentElement

  function render() {
    const availableWidth = container.clientWidth
    if (!availableWidth && previousWidth) return
    const width = Math.max(200, Math.min(availableWidth || 320, 400))
    const theme = matchAuthCard && root.dataset.theme === 'dark' ? 'outline_dark' : 'outline'
    if (width === previousWidth && theme === previousTheme) return
    previousWidth = width
    previousTheme = theme
    container.replaceChildren()
    sdk.renderButton(container, {
      theme,
      size: 'large',
      text: 'continue_with',
      width,
      click_listener: allowGoogleAutoSignIn,
    })
  }

  render()
  if (!matchAuthCard) return

  const resize = new ResizeObserver(render)
  resize.observe(container)
  const theme = new MutationObserver(render)
  theme.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
  return () => {
    resize.disconnect()
    theme.disconnect()
  }
}

export function useGoogleSignIn({ mode, matchAuthCard = false, onSuccess, onBusyChange }: Options) {
  const button = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onSuccess, onBusyChange })
  const [error, setError] = useState<ReturnType<typeof signInError>>()
  const [busy, setBusy] = useState(false)
  const [available, setAvailable] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    callbacks.current = { onSuccess, onBusyChange }
  }, [onSuccess, onBusyChange])
  useEffect(() => {
    const abort = new AbortController()
    const container = button.current
    let active = true
    const operation = mode === 'bind' ? 'Google 账号绑定' : 'Google 登录'
    let submitted = false
    let identity: GoogleIdentity | undefined
    let disposeButton: (() => void) | undefined
    function pending(value: boolean) {
      setBusy(value)
      callbacks.current.onBusyChange?.(value)
    }
    async function start() {
      const options = await getAuthOptions()
      if (!active || !options.googleClientId) return
      if (mode !== 'bind' && (await hasCurrentSession(abort.signal))) return
      if (!active) return
      setAvailable(true)
      const [sdk, challenge] = await Promise.all([
        loadGoogleIdentity(),
        beginGoogle(mode === 'bind' ? 'bind' : 'login', abort.signal),
      ])
      if (!active) return
      identity = sdk
      const autoSelect = mode !== 'bind' && googleAutoSignInAllowed()
      sdk.initialize({
        client_id: options.googleClientId,
        nonce: challenge.nonce,
        auto_select: autoSelect,
        callback: async ({ credential }) => {
          if (!active || submitted) return
          submitted = true
          pending(true)
          try {
            await completeGoogle(mode === 'bind' ? 'bind' : 'login', credential)
            if (!active) return
            allowGoogleAutoSignIn()
            pending(false)
            if (callbacks.current.onSuccess) callbacks.current.onSuccess()
            else window.location.assign(loginDestination())
          } catch (cause) {
            if (active) {
              setError(signInError(cause, operation))
              pending(false)
            }
          }
        },
      })
      if (mode !== 'one-tap' && container) {
        disposeButton = mountButton(sdk, container, matchAuthCard)
      }
      if (mode === 'one-tap' || autoSelect) sdk.prompt()
    }
    setError(undefined)
    void start().catch((cause) => {
      if (active && !abort.signal.aborted) setError(signInError(cause, operation + '初始化'))
    })
    return () => {
      active = false
      abort.abort()
      disposeButton?.()
      identity?.cancel()
      container?.replaceChildren()
    }
  }, [mode, attempt, matchAuthCard])
  return { button, error, busy, available, retry: () => setAttempt((value) => value + 1) }
}
