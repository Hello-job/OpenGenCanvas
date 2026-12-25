import {
  audioGain,
  clipDuration,
  clipHidden,
  clipMuted,
  previewDuration,
  EDIT_FRAME_RATE,
  projectSize,
  timelineRows,
} from '@/components/video-editor/utils/timeline'
import { videoBounds } from '@/components/video-editor/utils/preview-geometry'
import { audioEnvelope } from '@/components/video-editor/utils/audio-envelope'
import type { MediaClip, VideoEditDocument } from '@/components/video-editor/types'

import type { VideoRate } from './export-media-rate'

const escapeXml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

type Keyframe = {
  when: number
  value: number
  flag?: 'speedkfstart' | 'speedkfin' | 'speedkfout' | 'speedkfend'
}

function effect(
  name: string,
  id: string,
  media: string,
  parameters: Record<string, string | number | Keyframe[]>,
) {
  const values = Object.entries(parameters)
    .map(([key, value]) => {
      const data = Array.isArray(value)
        ? value
            .map(({ when, value, flag }) => {
              const marker = flag
                ? `<speedvirtualkf>TRUE</speedvirtualkf><${flag}>TRUE</${flag}>`
                : ''
              return `<keyframe><when>${when}</when><value>${value}</value>${marker}</keyframe>`
            })
            .join('')
        : `<value>${value}</value>`
      return `<parameter><parameterid>${key}</parameterid><name>${key}</name>${data}</parameter>`
    })
    .join('')
  const type = media === 'video' && id !== 'timeremap' ? 'motion' : 'filter'
  return `<filter><effect><name>${name}</name><effectid>${id}</effectid><effecttype>${type}</effecttype><mediatype>${media}</mediatype>${values}</effect></filter>`
}

// XML 同轨片段不能重叠。居中转场保留原切点，只有实际重叠的片段需要分轨。
function mediaLanes(doc: VideoEditDocument, frames: (seconds: number) => number) {
  return timelineRows(doc)
    .reverse()
    .flatMap(({ clips }) => {
      const lanes: MediaClip[][] = []
      for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
        if (clip.kind === 'text') continue
        const lane = lanes.find((items) => {
          const last = items[items.length - 1]
          return frames(last.start + clipDuration(last)) <= frames(clip.start)
        })
        if (lane) lane.push(clip)
        else lanes.push([clip])
      }
      return lanes
    })
}

// 调用方传入的素材地址均已改为压缩包内的相对路径。
export function premiereXml(
  doc: VideoEditDocument,
  name: string,
  audioSources: ReadonlyMap<string, { channels: number; sampleRate: number }>,
  videoRates: ReadonlyMap<string, VideoRate> = new Map(),
) {
  const { width, height } = projectSize(doc)
  const frameRate = doc.frameRate ?? EDIT_FRAME_RATE
  const frames = (seconds: number) => Math.round(seconds * frameRate)
  const rateXml = (timebase: number, ntsc = false) =>
    `<rate><timebase>${timebase}</timebase><ntsc>${ntsc ? 'TRUE' : 'FALSE'}</ntsc></rate>`
  const rate = rateXml(frameRate)
  const lanes = mediaLanes(doc, frames)
  const files = new Map<string, string>()
  let nextId = 0
  const audioFormat = (sampleRate: number) =>
    `<samplecharacteristics><depth>16</depth><samplerate>${sampleRate}</samplerate></samplecharacteristics>`
  const videoFormat = (w: number, h: number, clock = rate) =>
    `<samplecharacteristics>${clock}<width>${w}</width><height>${h}</height><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics>`
  function file(clip: MediaClip, sourceFrames: number) {
    const { source } = clip
    const known = files.get(source.url)
    if (known) return `<file id="${known}"/>`
    const id = `file-${files.size + 1}`
    files.set(source.url, id)
    const videoRate = videoRates.get(source.url)
    const sourceRate = videoRate ? rateXml(videoRate.timebase, videoRate.ntsc) : rate
    const video =
      source.kind === 'audio'
        ? ''
        : `<video>${videoFormat(source.width, source.height, sourceRate)}</video>`
    const stream = audioSources.get(source.url)
    const audio = stream
      ? `<audio>${audioFormat(stream.sampleRate)}<channelcount>${stream.channels}</channelcount></audio>`
      : ''
    const path = source.url.split('/').map(encodeURIComponent).join('/')
    return `<file id="${id}"><name>${escapeXml(source.url.split('/').at(-1)!)}</name><pathurl>./${path}</pathurl>${sourceRate}<duration>${sourceFrames}</duration><media>${video}${audio}</media></file>`
  }
  function item(clip: MediaClip, media: 'video' | 'audio', channel: number, head = 0, tail = 0) {
    const still = clip.source.kind === 'image'
    const enabled = media === 'video' ? !clipHidden(doc, clip) : !clipMuted(doc, clip)
    const start = frames(clip.start)
    const end = Math.max(start + 1, frames(clip.start + clipDuration(clip)))
    // start/end 和变速后的 in/out 在序列时基上，文件和速度曲线的取样位置使用素材时基。
    const videoRate = videoRates.get(clip.source.url)
    const fps = videoRate ? videoRate.timebase / (videoRate.ntsc ? 1.001 : 1) : frameRate
    const sourceFrames = videoRate?.frames ?? Math.round(clip.source.duration * fps)
    const inFrame = still ? 0 : frames(clip.in / clip.speed) - head
    const outFrame = inFrame + (end - start) + head + tail
    const duration = Math.max(outFrame, frames(clip.source.duration / clip.speed))
    let filters = ''
    if (!still && clip.speed !== 1) {
      const graph: Keyframe[] = []
      if (inFrame > 0) graph.push({ when: 0, value: 0, flag: 'speedkfstart' })
      graph.push(
        {
          when: inFrame,
          value: Math.min(sourceFrames, clip.in * fps),
          flag: 'speedkfin',
        },
        {
          when: outFrame,
          value: Math.min(sourceFrames, clip.out * fps),
          flag: 'speedkfout',
        },
      )
      if (outFrame < duration)
        graph.push({ when: duration, value: sourceFrames, flag: 'speedkfend' })
      filters += effect('Time Remap', 'timeremap', media, {
        speed: clip.speed * 100,
        reverse: 'FALSE',
        variablespeed: 'FALSE',
        graphdict: graph,
      })
    }
    if (media === 'video') {
      const bounds = videoBounds(clip, width, height)
      const x = (bounds.x + bounds.width / 2) / width - 0.5
      const y = (bounds.y + bounds.height / 2) / height - 0.5
      const scaleX = bounds.width / clip.source.width
      const scaleY = bounds.height / clip.source.height
      filters += effect('Basic Motion', 'basic', media, {
        scale: 100 * Math.max(scaleX, scaleY),
        center: `<horiz>${x}</horiz><vert>${y}</vert>`,
      })
      if (clip.transform?.scaleY !== undefined && clip.transform.scaleY !== clip.transform.scale) {
        filters += effect('Distort', 'deformation', media, {
          aspect: (100 * (scaleY - scaleX)) / Math.min(scaleX, scaleY),
        })
      }
      if (clip.opacity !== undefined)
        filters += effect('Opacity', 'opacity', media, {
          opacity: clip.opacity * 100,
        })
    } else {
      let level: number | Keyframe[] = clip.volume
      if (clip.fadeIn || clip.fadeOut) {
        const envelope = audioEnvelope(clip)
        const length = clipDuration(clip)
        const times = [0, length]
        for (const boundary of [envelope.fadeIn, envelope.duration - envelope.fadeOut]) {
          const t = (boundary - envelope.offset) / envelope.rate
          if (t > 0 && t < length) times.push(t)
        }
        const levels = new Map<number, number>()
        for (const t of times.sort((a, b) => a - b)) {
          const when = t === length ? outFrame : inFrame + frames(t)
          // 结束时刻已在片段外，取左极限，避免分割点产生意外静音。
          const value = audioGain(clip, clip.start + Math.min(t, length - 1e-8))
          levels.set(when, Number(value.toFixed(6)))
        }
        level = Array.from(levels, ([when, value]) => ({ when, value }))
      }
      filters += effect('Audio Levels', 'audiolevels', media, { level })
    }
    return `<clipitem id="clipitem-${++nextId}"><name>${escapeXml(clip.source.label)}</name><enabled>${enabled ? 'TRUE' : 'FALSE'}</enabled><duration>${duration}</duration>${rate}<start>${head ? -1 : start}</start><end>${tail ? -1 : end}</end><in>${inFrame}</in><out>${outFrame}</out>${still ? '<stillframe>TRUE</stillframe>' : ''}${file(clip, sourceFrames)}<sourcetrack><mediatype>${media}</mediatype><trackindex>${channel}</trackindex></sourcetrack>${filters}</clipitem>`
  }
  const markers: string[] = []
  const videoTracks = lanes
    .filter((lane) => lane[0].kind === 'video')
    .map((lane) => {
      // 编辑器可以用首尾帧补齐转场，XMEML 需要两侧真实素材。无余量时保留切点并标记范围。
      const transitions = lane.map((right, i) => {
        const left = lane[i - 1]
        const tr = right.transition
        if (!tr || tr.from !== left?.id) return
        const cut = frames(right.start)
        const start = frames(right.start - tr.duration / 2)
        const end = frames(right.start + tr.duration / 2)
        const head = cut - start,
          tail = end - cut
        if (
          tr.kind === 'dissolve' &&
          head > 0 &&
          tail > 0 &&
          left.speed === 1 &&
          right.speed === 1 &&
          left.source.kind === 'video' &&
          right.source.kind === 'video' &&
          frames(left.source.duration - left.out) >= tail &&
          frames(right.in) >= head
        ) {
          return {
            head,
            tail,
            xml: `<transitionitem><start>${start}</start><end>${end}</end><alignment>center</alignment>${rate}<effect><name>Cross Dissolve</name><effectid>Cross Dissolve</effectid><effectcategory>Dissolve</effectcategory><effecttype>transition</effecttype><mediatype>video</mediatype></effect></transitionitem>`,
          }
        }
        markers.push(
          `<marker><name>${escapeXml(tr.kind)}</name><in>${start}</in><out>${end}</out></marker>`,
        )
      })
      const items = lane.map(
        (clip, i) =>
          (transitions[i]?.xml ?? '') +
          item(clip, 'video', 1, transitions[i]?.head, transitions[i + 1]?.tail),
      )
      return `<track>${items.join('')}</track>`
    })
    .join('')
  const audioTracks = lanes
    .flatMap((lane) => {
      const count = (clip: MediaClip) => audioSources.get(clip.source.url)?.channels ?? 0
      const channels = Math.max(...lane.map(count))
      return Array.from({ length: channels }, (_, index) => {
        const items = lane
          .filter((clip) => count(clip) > index)
          .map((clip) => item(clip, 'audio', index + 1))
          .join('')
        const output = channels === 2 ? `<outputchannelindex>${index + 1}</outputchannelindex>` : ''
        return `<track>${items}${output}</track>`
      })
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5"><sequence id="sequence-1"><name>${escapeXml(name)}</name><duration>${frames(previewDuration(doc))}</duration>${rate}<media><video><format>${videoFormat(width, height)}</format>${videoTracks}</video><audio><format>${audioFormat(48000)}</format><outputs><group><index>1</index><numchannels>2</numchannels><downmix>0</downmix><channel><index>1</index></channel><channel><index>2</index></channel></group></outputs>${audioTracks}</audio></media>${markers.join('')}</sequence></xmeml>`
}
