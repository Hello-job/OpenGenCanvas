import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { relayMessages as msg } from '@/i18n/messages/relay-plugins'

export type RelayPlugin = components['schemas']['RelayPlugin']
export type RelayResult = components['schemas']['RelayInstallResult']
const path = 'admin/relay-plugins'

export function getRelayCatalog() {
  return accountRequest<components['schemas']['RelayCatalog']>(path)
}

export async function installRelay(plugin: RelayPlugin, apiKey: string, publish: boolean) {
  const input: components['schemas']['RelayInstallInput'] = {
    revision: plugin.revision,
    apiKey: apiKey.trim(),
    publish,
  }
  const result = await accountRequest<RelayResult>(
    `${path}/${encodeURIComponent(plugin.id)}/install`,
    input,
  )
  if (
    !result.connectionId ||
    !result.installed?.length ||
    !Array.isArray(result.skipped) ||
    result.published !== publish
  )
    throw new Error(msg.uncertain)
  return result
}
