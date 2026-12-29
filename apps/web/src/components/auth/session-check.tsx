import { useEffect } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'

export function SessionCheck() {
  const protectedPage = useRouterState({
    select: (state) => state.matches.some((match) => match.context && 'user' in match.context),
  })
  useEffect(() => {
    if (!protectedPage) return
    const controller = new AbortController()
    let checking = false
    async function check() {
      if (checking || document.visibilityState !== 'visible') return
      checking = true
      try {
        await sessionFetch('/api/v1/auth/me', { cache: 'no-store', signal: controller.signal })
      } catch {
        // Losing connectivity does not imply that the user signed out.
      } finally {
        checking = false
      }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) void check()
    }
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', restore)
    document.addEventListener('visibilitychange', check)
    return () => {
      controller.abort()
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('visibilitychange', check)
    }
  }, [protectedPage])
  return null
}
