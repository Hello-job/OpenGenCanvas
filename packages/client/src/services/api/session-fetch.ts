import { loginHref, webLoginPath } from '@opengencanvas/client/lib/auth/login-redirect'
import { disableGoogleAutoSignIn } from '@opengencanvas/client/lib/auth/google-identity'

let redirecting: Promise<void> | undefined

export function expireSession() {
  if (typeof window === 'undefined' || /^\/login\/?$/.test(window.location.pathname)) return
  if (redirecting) return redirecting
  const { pathname, search } = window.location
  const admin = pathname === '/admin' || pathname.startsWith('/admin/')
  const target = admin ? loginHref(pathname + search) : webLoginPath(pathname, search)
  disableGoogleAutoSignIn()

  // Keep the original response available to callers, but don't let their error UI
  // race the login navigation. A cancelled unload must allow another attempt.
  redirecting = new Promise<void>((resolve) => {
    const navigation = (window as Window & { navigation?: EventTarget }).navigation
    const finish = () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', finish)
      navigation?.removeEventListener('navigateerror', finish)
      redirecting = undefined
      resolve()
    }
    // Older browsers have no event for a cancelled beforeunload prompt.
    const timer = setTimeout(finish, 15000)
    window.addEventListener('pagehide', finish)
    navigation?.addEventListener('navigateerror', finish)
  })
  window.location.replace(target)
  return redirecting
}

// Only our API can expire the application session, never a signed external asset URL.
export async function sessionFetch(input: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(input, init)
  } catch (error) {
    if (init?.signal?.aborted || (error instanceof Error && error.name === 'AbortError'))
      throw error
    throw new Error('网络连接失败，请稍后重试', { cause: error })
  }
  if (typeof window === 'undefined' || response.status !== 401) return response
  const url = new URL(input, window.location.origin)
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/v1/')) return response
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { error?: string } | null
  // Wrong passwords and invalid Google credentials also use 401, but do not expire a session.
  const login = ['/api/v1/auth/login', '/api/v1/auth/google/login'].includes(url.pathname)
  if (body?.error === 'unauthorized' || (!body?.error && !login)) {
    await expireSession()
  }
  return response
}
