import type { MediaAsset } from '@/types/media'

export type AudioAsset = Extract<MediaAsset, { contentType: 'audio/mpeg' | 'audio/wav' }>

export function isAudioAsset(asset: MediaAsset | undefined): asset is AudioAsset {
  return asset?.contentType === 'audio/mpeg' || asset?.contentType === 'audio/wav'
}
