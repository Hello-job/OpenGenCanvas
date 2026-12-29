import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { AgentFile } from '@opengencanvas/client/types/agent'

type Schemas = components['schemas']
export const getFeishuConnection = (signal?: AbortSignal) =>
  accountRequest<Schemas['FeishuConnection']>('integrations/feishu', undefined, 'GET', { signal })
export const getFeishuPermissionCatalog = (signal?: AbortSignal) =>
  accountRequest<Schemas['FeishuPermissionCatalog']>(
    'integrations/feishu/permissions/catalog',
    undefined,
    'GET',
    { signal },
  )
export const saveFeishuPermissions = (
  input: Schemas['FeishuPermissionsInput'],
  signal?: AbortSignal,
) =>
  accountRequest<Schemas['FeishuConnection']>('integrations/feishu/permissions', input, 'PUT', {
    signal,
  })
export const authorizeFeishu = () =>
  accountRequest<Schemas['FeishuAuthorization']>('integrations/feishu/authorize', {})
export const disconnectFeishu = () => accountRequest<void>('integrations/feishu', {}, 'DELETE')
export const saveFeishuCapabilities = (
  input: Schemas['FeishuCapabilitiesInput'],
  signal?: AbortSignal,
) =>
  accountRequest<Schemas['FeishuConnection']>('integrations/feishu/capabilities', input, 'PUT', {
    signal,
  })
export const importFeishuDocument = (input: Schemas['FeishuDocumentInput'], signal?: AbortSignal) =>
  accountRequest<AgentFile>('integrations/feishu/documents', input, 'POST', { signal })

export const beginFeishuSetup = (input: Schemas['FeishuSetupInput'], signal?: AbortSignal) =>
  accountRequest<Schemas['FeishuSetup']>('integrations/feishu/setup', input, 'POST', { signal })
export const pollFeishuSetup = (id: string, signal?: AbortSignal) =>
  accountRequest<Schemas['FeishuSetup']>(
    `integrations/feishu/setup/${encodeURIComponent(id)}/poll`,
    {},
    'POST',
    { signal },
  )
export const cancelFeishuSetup = (id: string) =>
  accountRequest<void>(`integrations/feishu/setup/${encodeURIComponent(id)}`, {}, 'DELETE')
