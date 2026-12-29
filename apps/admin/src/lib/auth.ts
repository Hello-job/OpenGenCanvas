import { loginHref, webHref } from '@opengencanvas/client/lib/auth/login-redirect'
import { createServerFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'
import { redirect } from '@tanstack/react-router'
import type { components } from '@opengencanvas/contracts'

export type User = components['schemas']['User']
export const currentUser = createServerFn({ method: 'GET' }).handler(async () => {
  const { readSession } = await import('@/server/session')
  return readSession(getRequestHeader('cookie') ?? null)
})
export async function requireUser(admin = false) {
  const user = await currentUser()
  if (!user) throw redirect({ href: loginHref() })
  if (admin && user.role !== 'admin') throw redirect({ href: webHref('/forbidden') })
  return { user }
}
