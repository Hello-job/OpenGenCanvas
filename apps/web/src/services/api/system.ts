import type { components } from '@opengencanvas/contracts'

export async function getSystemStatus(
  signal?: AbortSignal,
): Promise<components['schemas']['SystemStatus']> {
  const response = await fetch('/api/v1/system/status', { signal, credentials: 'same-origin' })
  if (!response.ok) throw new Error('服务暂不可用')
  const data: unknown = await response.json()
  if (!data || typeof data !== 'object' || !('status' in data) || data.status !== 'ready') {
    throw new Error('服务暂不可用')
  }
  return { status: 'ready' }
}
