import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
type S = components['schemas']
export type Channels = S['SalesDirectory']['channels']
export type Group = S['SalesGroup']
export type Override = S['SalesOverride']
const path = 'admin/credits/sales'
export const directory = (search = '', page = 0, signal?: AbortSignal) =>
  accountRequest<S['SalesDirectory']>(
    path + '?' + new URLSearchParams({ search, offset: String(page * 20) }),
    undefined,
    'GET',
    { signal },
  )
export const saveGroup = (g: Group) => accountRequest<Group>(path, g, 'PUT')
export const assignMember = (m: S['SalesMember']) =>
  accountRequest<S['SalesMember']>(path + '/member', m, 'PUT')
export type PlatformSales = S['SalesPlatform']
export const savePlatformSales = (p: PlatformSales) =>
  accountRequest<PlatformSales>(path + '/platform', p, 'PUT')
