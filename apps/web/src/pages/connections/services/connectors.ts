import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { components, paths } from '@opengencanvas/contracts'

export type AgentConnection = components['schemas']['AgentConnection']
export type ConnectionConsent = components['schemas']['AgentConnectionConsent']
type Connections =
  paths['/api/v1/connectors']['get']['responses'][200]['content']['application/json']

export const listAgentConnections = () => accountRequest<Connections>('connectors')
export const revokeAgentConnection = (id: string) =>
  accountRequest(`connectors/${encodeURIComponent(id)}`, {}, 'DELETE')
export const allowAccountConnection = (id: string) =>
  accountRequest(`connectors/${encodeURIComponent(id)}/account-access`, { accountAccess: true })
export const getConnectionConsent = (id: string) =>
  accountRequest<ConnectionConsent>(`connectors/authorization/${encodeURIComponent(id)}`)
export const decideConnectionConsent = (id: string, approve: boolean) => {
  const input: paths['/api/v1/connectors/authorization/{id}']['post']['requestBody']['content']['application/json'] =
    {
      approve,
      accountAccess: true,
    }
  return accountRequest<{ redirectUrl: string }>(
    `connectors/authorization/${encodeURIComponent(id)}`,
    input,
  )
}
