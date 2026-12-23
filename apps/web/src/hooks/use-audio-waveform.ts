import { useEffect, useState } from 'react'
import { isAudioAsset } from '@/pages/canvas/editor/audio/assets'
import type { MediaAsset } from '@/types/media'
import { audioPeaks, decodeAudioAsset } from '@/pages/canvas/editor/audio/processing'

export function useAudioWaveform(
  asset: MediaAsset | undefined,
  duration: number,
  enabled: boolean,
) {
  const [state, setState] = useState<{
    id: string
    buffer?: AudioBuffer
    peaks?: number[]
    error?: string
  }>()
  useEffect(() => {
    setState(undefined)
    if (!enabled || !duration || !isAudioAsset(asset)) return
    const abort = new AbortController()
    void decodeAudioAsset(asset, duration, abort.signal)
      .then((buffer) => {
        if (!abort.signal.aborted) setState({ id: asset.id, buffer, peaks: audioPeaks(buffer) })
      })
      .catch((reason: unknown) => {
        if (!abort.signal.aborted)
          setState({
            id: asset.id,
            error: reason instanceof Error ? reason.message : '波形读取失败',
          })
      })
    return () => abort.abort()
  }, [duration, enabled, asset])
  // Release decoded samples when deselected. Late decoding may finish, but it cannot
  // publish state after cancellation or after the source asset changes.
  return enabled && state?.id === asset?.id ? state : undefined
}
