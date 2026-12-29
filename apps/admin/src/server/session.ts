import type { User } from '@/lib/auth'

// This module is only imported by Start middleware and server-function handlers.
export async function readSession(cookie: string | null) {
  if (!cookie || !/(?:^|;\s*)opengencanvas_session=[^;\s]+/.test(cookie)) return null
  const base = process.env.API_INTERNAL_URL || 'http://127.0.0.1:8088'
  const response = await fetch(`${base}/api/v1/auth/me`, {
    headers: { cookie },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  if (response.status === 401) return null
  if (!response.ok) throw new Error('账户服务暂时不可用')
  return (await response.json()) as User
}
