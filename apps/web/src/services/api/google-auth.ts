import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

export type GoogleLink = components['schemas']['GoogleLink']
export type AuthOptions = components['schemas']['AuthOptions']
export const getAuthOptions = (signal?: AbortSignal) =>
  accountRequest<AuthOptions>('auth/options', undefined, 'GET', { signal })
export const getGoogleLink = () => accountRequest<GoogleLink>('auth/google/link')
export const unlinkGoogle = () => accountRequest('auth/google/link', {}, 'DELETE')
export function beginGoogle(intent: 'login' | 'bind', signal: AbortSignal) {
  const request = () =>
    accountRequest<components['schemas']['GoogleChallenge']>(
      'auth/google/challenge',
      { intent },
      'POST',
      { signal },
    )
  // Serialize the first cookie creation across tabs; subsequent requests reuse it.
  return navigator.locks
    ? navigator.locks.request('opengencanvas.google.challenge', { signal }, request)
    : request()
}
export const completeGoogle = (intent: 'login' | 'bind', credential: string) =>
  accountRequest<GoogleLink | components['schemas']['User']>(
    intent === 'bind' ? 'auth/google/link' : 'auth/google/login',
    { credential },
  )

export async function hasCurrentSession(signal: AbortSignal) {
  const response = await fetch('/api/v1/auth/me', {
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  })
  if (response.status === 401) return false
  if (!response.ok) throw new Error('账户服务暂时不可用，请稍后重试')
  return true
}
