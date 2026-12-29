import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type {
  AnnouncementInput,
  AnnouncementSetting,
} from '@opengencanvas/client/types/announcement'
import type {
  PlatformSettingMap,
  RuntimePolicySetting,
  StorageInput,
  StorageSetting,
} from '../types'

export function getPlatformSetting<K extends keyof PlatformSettingMap>(
  kind: K,
  signal?: AbortSignal,
) {
  return accountRequest<PlatformSettingMap[K]>(`admin/settings/${kind}`, undefined, 'GET', {
    signal,
  })
}

export function getBillingImpact(signal?: AbortSignal) {
  return accountRequest<components['schemas']['BillingImpact']>(
    'admin/settings/billing-impact',
    undefined,
    'GET',
    { signal },
  )
}
export async function saveRuntimePolicy(
  input: Pick<RuntimePolicySetting, 'version' | 'policy'> & { preview?: string },
) {
  const result = await accountRequest<RuntimePolicySetting>(
    'admin/settings/runtime-policy',
    input,
    'PUT',
  )
  if (result.version !== input.version + 1 || !result.policy)
    throw new Error('保存结果不完整，请重新载入核对')
  return result
}

export async function saveAnnouncement(input: AnnouncementInput) {
  const result = await accountRequest<AnnouncementSetting>(
    'admin/settings/announcement',
    input,
    'PUT',
  )
  if (result.version !== input.version + 1 || !result.announcement)
    throw new Error('保存结果不完整，请重新载入核对')
  return result
}

export async function saveStorage(input: StorageInput) {
  const result = await accountRequest<StorageSetting>('admin/settings/storage', input, 'PUT')
  if (result.version !== input.version + 1 || result.provider !== input.provider)
    throw new Error('保存结果不完整，请重新载入核对')
  return result
}

export function testStorage(version: number) {
  return accountRequest<StorageSetting>('admin/settings/storage/test', { version })
}
