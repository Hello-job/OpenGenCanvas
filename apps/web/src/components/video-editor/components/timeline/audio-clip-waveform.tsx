import { memo, useEffect, useMemo, useState } from 'react'
import { useMotionValue } from 'motion/react'
import { AudioWaveform } from '@/components/video-editor/components/timeline/audio-waveform'
import { useVideoEditorServices } from '../../video-editor-context'
import { sampleTimelineWaveform, waveformRange } from '../../utils/timeline-waveform'
import type { MediaClip } from '../../types'

function AudioClipWaveformView({
  clip,
  width,
  playhead,
  visibleFrom,
  visibleTo,
}: {
  clip: MediaClip
  width: number
  playhead: number
  visibleFrom: number
  visibleTo: number
}) {
  const { loadWaveform } = useVideoEditorServices()

  const [waveform, setWaveform] = useState<{
    url: string
    levels: number[]
  } | null>(null)
  useEffect(() => {
    if (!loadWaveform) return
    let active = true
    void loadWaveform(clip.source.url)
      .then((levels) => {
        if (active) setWaveform({ url: clip.source.url, levels })
      })
      .catch(() => {
        // The clip remains editable if optional waveform decoding is unavailable.
      })
    return () => {
      active = false
    }
  }, [clip.source.url, loadWaveform])
  // 波形按整段音频的时间对齐，只为时间线可见范围分配画布。
  const left = Math.max(0, Math.floor(visibleFrom))
  const right = Math.min(width, Math.ceil(visibleTo))
  const position = Math.max(0, Math.min(1, (playhead - left) / Math.max(1, right - left)))
  const progress = useMotionValue(position)
  useEffect(() => progress.set(position), [position, progress])
  const { url, duration } = clip.source
  const range = useMemo(() => {
    if (waveform?.url !== url || !waveform.levels.length) return null
    return waveformRange(waveform.levels, duration, clip.in, clip.out)
  }, [waveform, url, duration, clip.in, clip.out])
  const envelope = useMemo(() => {
    if (!range || right <= left) return null
    return sampleTimelineWaveform(range, clip, width, left, right)
  }, [range, clip, width, left, right])
  if (!envelope)
    return clip.kind === 'video' ? null : (
      <span className="truncate px-3 text-white/85">{clip.source.label}</span>
    )
  return (
    <span
      aria-hidden="true"
      className="edit-waveform pointer-events-none absolute inset-y-0"
      style={{ left, width: right - left, maskPosition: `${-left}px 0` }}
    >
      <AudioWaveform fixed peaks={envelope.peaks} rms={envelope.rms} progress={progress} />
    </span>
  )
}
export const AudioClipWaveform = memo(AudioClipWaveformView)
