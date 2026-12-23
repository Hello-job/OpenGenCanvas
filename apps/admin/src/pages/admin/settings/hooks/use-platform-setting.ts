import { useQuery } from '@tanstack/react-query'
import { getPlatformSetting } from '../services/platform-settings'
import type { PlatformSettingMap } from '../types'

export function usePlatformSetting<K extends keyof PlatformSettingMap>(kind: K) {
  return useQuery({
    queryKey: ['platform-setting', kind],
    queryFn: ({ signal }) => getPlatformSetting(kind, signal),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}
