import type { VideoEditorExportSettings } from '@/components/video-editor/types'

type DeviceHints = {
  hardwareConcurrency?: number
  deviceMemory?: number
}

/** Conservative UI hints, not a measurement of encoding speed or free memory. */
export function recommendExportResolution({
  hardwareConcurrency,
  deviceMemory,
}: DeviceHints): VideoEditorExportSettings['resolution'] {
  const valid = (value: number | undefined): value is number =>
    value !== undefined && Number.isFinite(value) && value > 0
  if (
    (valid(deviceMemory) && deviceMemory <= 2) ||
    (valid(hardwareConcurrency) && hardwareConcurrency <= 2)
  )
    return 480
  if (
    valid(deviceMemory) &&
    deviceMemory >= 8 &&
    valid(hardwareConcurrency) &&
    hardwareConcurrency >= 8
  )
    return 1080
  return 720
}
