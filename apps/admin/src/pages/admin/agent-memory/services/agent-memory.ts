import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
export type MemorySetting = components['schemas']['AgentMemorySetting']
export const getMemorySetting = (signal?: AbortSignal) =>
  accountRequest<MemorySetting>('admin/agent/memory', undefined, 'GET', { signal })
export async function saveMemorySetting(input: MemorySetting) {
  const result = await accountRequest<MemorySetting>('admin/agent/memory', input, 'PUT')
  if (result.version !== input.version + 1) throw new Error('保存结果不完整，请重新载入核对')
  return result
}
