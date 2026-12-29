import type { components } from '@opengencanvas/contracts'
import type { AnnouncementSetting } from '@opengencanvas/client/types/announcement'

export type RuntimePolicy = components['schemas']['RuntimePolicy']
export type RuntimePolicySetting = components['schemas']['RuntimePolicySetting']
export type StorageSetting = components['schemas']['StorageSetting']
export type StorageInput = components['schemas']['StorageInput']
export type PlatformSettingMap = {
  announcement: AnnouncementSetting
  'runtime-policy': RuntimePolicySetting
  storage: StorageSetting
}
