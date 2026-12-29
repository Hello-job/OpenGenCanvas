import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

type Schema = components['schemas']
const path = (id: string) => 'admin/gateway/procurement/' + encodeURIComponent(id)

export function publishProcurement(id: string, input: Schema['ProcurementInput']) {
  return accountRequest<Schema['Procurement']>(path(id), input, 'PUT')
}
export function readProcurement(id: string, version: number) {
  return accountRequest<Schema['Procurement']>(path(id) + '?version=' + version, undefined, 'GET')
}
