import { apiErrorMessage } from '@openmera/client/services/api/auth'
import type { Connection, ConnectionPreset } from '../types'

export type ModelWorkspaceSearch = {
  connection?: string
}

export function modelWorkspaceSearch(search: Record<string, unknown>): ModelWorkspaceSearch {
  return { connection: typeof search.connection === 'string' ? search.connection : undefined }
}

export type UpdateModelWorkspace = (patch: Partial<ModelWorkspaceSearch>, replace?: boolean) => void

export function connectionPreset(
  connection: Pick<Connection, 'provider' | 'baseUrl'>,
  presets: ConnectionPreset[],
) {
  return presets.find(
    (preset) => preset.provider === connection.provider && preset.baseUrl === connection.baseUrl,
  )
}

export function connectionCheck(connection: Connection) {
  if (
    !['openai-compatible', 'apimart', 'minimax', 'metaso', 'vidu'].includes(connection.provider)
  ) {
    return { label: '不支持检查', supported: false }
  }
  if (!connection.lastTestedAt || connection.lastTestVersion !== connection.version) {
    return { label: '未测试', supported: true }
  }
  return {
    label: connection.lastTestOk
      ? '连接通过'
      : apiErrorMessage(connection.lastTestError || 'upstream_unavailable'),
    supported: true,
    testedAt: connection.lastTestedAt,
    failed: !connection.lastTestOk,
  }
}
