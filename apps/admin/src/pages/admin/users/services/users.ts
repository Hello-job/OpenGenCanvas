import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

export const listAdminUsers = (offset: number) =>
  accountRequest<components['schemas']['UserList']>(`admin/users?offset=${offset}`)

export const createAdminUser = (email: string) =>
  accountRequest<components['schemas']['CreatedUser']>('admin/users', { email })

export const updateAdminUser = (id: string, input: components['schemas']['UserUpdate']) =>
  accountRequest(`admin/users/${id}`, input, 'PATCH')

export const resetAdminUserPassword = (id: string) =>
  accountRequest<components['schemas']['SetupLink']>(`admin/users/${id}/reset-password`, {})
