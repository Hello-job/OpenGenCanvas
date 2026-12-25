import { videoBounds } from '@/components/video-editor/utils/preview-geometry'
import { clipDuration } from '@/components/video-editor/utils/timeline'
import type { MediaClip } from '@/components/video-editor/types'
import { appendTransitionChain } from '../runtime/export-transitions'

export type VideoOverlay = {
  clip: MediaClip
  index: number
  appearance: string
}

export function appendVideoOverlays(
  filters: string[],
  track: VideoOverlay[],
  size: { width: number; height: number },
  frameRate: number,
  background: string,
) {
  let video = background
  for (let start = 0; start < track.length;) {
    let end = start + 1
    while (end < track.length && track[end].clip.transition) end++
    const group = track.slice(start, end)
    const first = group[0],
      last = group[group.length - 1]
    const from = first.clip.start,
      until = last.clip.start + clipDuration(last.clip)
    const sources = group.map(({ clip, index, appearance }) => {
      const bounds = videoBounds(clip, size.width, size.height)
      const width = Math.max(2, Math.round(bounds.width)),
        height = Math.max(2, Math.round(bounds.height))
      const speed = clip.source.kind === 'image' ? 1 : clip.speed
      const pts = `(PTS-STARTPTS)/${speed}`
      const scale = `[${index}:v]scale=${width}:${height},setsar=1${appearance}`
      const position = `x=${Math.round(bounds.x)}:y=${Math.round(bounds.y)}`
      if (group.length === 1) {
        filters.push(`${scale},setpts=${pts}+${from}/TB[pip${index}]`)
        return { clip, input: `pip${index}`, position }
      }
      // 先在透明全幅画布中定位，再预乘透明度。直接混合直通 RGB 会让透明边缘变暗。
      filters.push(
        `${scale},setpts=${pts},fps=${frameRate}[pip${index}]`,
        `color=c=black@0:s=${size.width}x${size.height}:r=${frameRate}:d=${clipDuration(clip)},format=rgba[clear${index}]`,
        `[clear${index}][pip${index}]overlay=${position}:format=rgb:shortest=1,format=gbrap,premultiply=inplace=1:planes=7[alpha${index}]`,
      )
      return {
        clip,
        input: `alpha${index}`,
        position: 'format=rgb:alpha=premultiplied',
      }
    })
    const input =
      group.length === 1
        ? sources[0].input
        : appendTransitionChain(filters, sources, frameRate, 'overlay')
    filters.push(
      `[${video}][${input}]overlay=${sources[0].position}:eof_action=pass:repeatlast=0:enable='gte(t,${from})*lt(t,${until})'[layer${first.index}]`,
    )
    video = `layer${first.index}`
    start = end
  }
  return video
}
