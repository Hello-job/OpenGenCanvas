import { workspaceReturnTo } from '@opengencanvas/client/lib/auth/login-redirect'
import { createServerFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'
import { redirect } from '@tanstack/react-router'
import type { components } from '@opengencanvas/contracts'

export type User = components['schemas']['User']
export const currentUser = createServerFn({ method: 'GET' }).handler(async () => {
  const { readSession } = await import('@/server/session')
  return readSession(getRequestHeader('cookie') ?? null)
})
export async function requireUser(admin = false, returnTo?: string) {
  const user = await currentUser()
  if (!user)
    throw redirect({
      to: '/login',
      search: { returnTo: returnTo && workspaceReturnTo(returnTo) },
      replace: true,
    })
  if (admin && user.role !== 'admin') throw redirect({ to: '/forbidden' })
  return { user }
}
