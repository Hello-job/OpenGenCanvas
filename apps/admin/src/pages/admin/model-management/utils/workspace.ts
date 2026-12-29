import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import type { Connection, ConnectionPreset } from '../types'

export type ModelWorkspaceSearch = {
  connection?: string
  model?: string
}

export function modelWorkspaceSearch(search: Record<string, unknown>): ModelWorkspaceSearch {
  return {
    connection: typeof search.connection === 'string' ? search.connection : undefined,
    model: typeof search.model === 'string' ? search.model : undefined,
  }
}

export type UpdateModelWorkspace = (patch: Partial<ModelWorkspaceSearch>, replace?: boolean) => void

// Preserve the complete server order, independent of table filters and pagination.
export function groupModelsByChannel<T extends { connectionId: string }>(models: readonly T[]) {
  const groups = new Map<string, T[]>()
  for (const model of models) {
    const group = groups.get(model.connectionId)
    if (group) group.push(model)
    else groups.set(model.connectionId, [model])
  }
  return groups
}

// The health index contains both channel and model entries. Never add partial totals.
export function channelRequestTotal(
  channels: readonly Pick<Connection, 'id'>[],
  traffic?: ReadonlyMap<string, { requests24h: number }>,
) {
  if (!traffic) return undefined
  let total = 0
  for (const { id } of channels) {
    const row = traffic.get(id)
    if (!row) return undefined
    total += row.requests24h
  }
  return total
}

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
