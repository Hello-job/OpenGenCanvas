import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { LogicalModel, LogicalModelInput } from '../types'

const base = 'admin/logical-models'

export const listLogicalModels = (signal?: AbortSignal) =>
  accountRequest<components['schemas']['LogicalModelList']>(base, undefined, 'GET', { signal })

export async function saveLogicalModel(id: string | undefined, draft: LogicalModelInput) {
  const saved = await accountRequest<LogicalModel>(
    id ? `${base}/${id}` : base,
    draft,
    id ? 'PUT' : 'POST',
  )
  if (
    !saved.id ||
    (id && saved.id !== id) ||
    saved.version !== draft.version + 1 ||
    saved.enabled !== draft.enabled ||
    saved.pricePolicy !== draft.pricePolicy ||
    (saved.routingMode ?? 'stable') !== (draft.routingMode ?? 'stable')
  ) {
    throw new Error('保存结果不完整，请重新载入核对')
  }
  return saved
}

export const pauseLogicalModel = ({ id, version }: LogicalModel) =>
  accountRequest<LogicalModel>(`${base}/${id}/pause`, { version })

export const archiveLogicalModel = ({ id, version }: LogicalModel) =>
  accountRequest(`${base}/${id}`, { version }, 'DELETE')

export const simulateLogicalModel = (
  id: string,
  input: components['schemas']['LogicalSimulationInput'],
) => accountRequest<components['schemas']['LogicalSimulation']>(`${base}/${id}/simulate`, input)
