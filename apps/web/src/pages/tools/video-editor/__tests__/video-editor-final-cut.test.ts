// @vitest-environment jsdom
import { expect, it } from 'vitest'
import type { MediaClip, TextClip, VideoEditDocument } from '@/components/video-editor/types'
import { finalCutXml } from '../utils/export-final-cut'
import { videoRate } from '../utils/export-media-rate'

const video: MediaClip = {
  id: 'base',
  kind: 'video',
  source: {
    id: 'video',
    label: 'Shot A & "B"',
    url: 'Resources/media #1.mp4',
    kind: 'video',
    duration: 12,
    width: 1920,
    height: 1080,
  },
  start: 1,
  in: 2,
  out: 5,
  speed: 1,
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
}
const audioSources = new Map([[video.source.url, { channels: 2, sampleRate: 48000 }]])

function parse(doc: VideoEditDocument) {
  const xml = new DOMParser().parseFromString(
    finalCutXml(doc, 'Test & "Review"', audioSources),
    'application/xml',
  )
  expect(xml.querySelector('parsererror')).toBeNull()
  return xml
}

it('references shared ZIP-relative media and anchors connected clips to the trimmed primary storyline', () => {
  const xml = parse({
    version: 1,
    frameRate: 25,
    aspectRatio: '9:16',
    resolution: 720,
    clips: [
      video,
      { ...video, id: 'next', start: 5, in: 0, out: 2 },
      { ...video, id: 'overlay', overlay: true, start: 1.4, in: 3, out: 4 },
      { ...video, id: 'audio', kind: 'audio', start: 4.5, in: 0, out: 2 },
    ],
  })
  expect(xml.documentElement.getAttribute('version')).toBe('1.9')
  expect(xml.querySelector('project')?.getAttribute('name')).toBe('Test & "Review"')
  const format = xml.querySelector('resources > format')!
  expect(format.getAttribute('frameDuration')).toBe('1/25s')
  expect(format.getAttribute('width')).toBe('720')
  expect(format.getAttribute('height')).toBe('1280')
  expect(xml.querySelectorAll('resources > asset')).toHaveLength(1)
  expect(xml.querySelector('media-rep')?.getAttribute('src')).toBe('./Resources/media%20%231.mp4')
  const [firstGap, primary, gap, next] = xml.querySelector('sequence > spine')!.children
  expect(firstGap.getAttribute('duration')).toBe('1s')
  expect(primary.getAttribute('start')).toBe('2s')
  expect(primary.getAttribute('duration')).toBe('3s')
  expect(next.getAttribute('offset')).toBe('5s')
  expect(primary.querySelector('asset-clip')?.getAttribute('lane')).toBe('1')
  expect(primary.querySelector('asset-clip')?.getAttribute('offset')).toBe('60/25s')
  expect(gap.querySelector('asset-clip')?.getAttribute('lane')).toBe('-1')
  expect(gap.querySelector('asset-clip')?.getAttribute('offset')).toBe('13/25s')
  expect(gap.querySelector('asset-clip')?.getAttribute('srcEnable')).toBe('audio')
})

it('keeps visible text editable over empty space and preserves its basic style', () => {
  const text: TextClip = {
    id: 'title',
    kind: 'text',
    text: '片名 & <B>',
    start: 0.5,
    duration: 1.5,
    x: 0.5,
    y: 0.75,
    fontSize: 40,
    color: '#ff0000',
    bold: true,
    align: 'left',
  }
  const xml = parse({
    version: 1,
    clips: [text, { ...text, id: 'hidden', hidden: true }],
  })
  const title = xml.querySelector('gap > title')!
  expect(xml.querySelectorAll('title')).toHaveLength(1)
  expect(title.getAttribute('ref')).toBe(xml.querySelector('resources effect')?.id)
  expect(title.getAttribute('offset')).toBe('15/30s')
  expect(title.querySelector('text text-style')?.textContent).toBe(text.text)
  const style = title.querySelector('text-style-def text-style')!
  expect(style.getAttribute('fontColor')).toBe('1 0 0 1')
  expect(style.getAttribute('bold')).toBe('1')
  expect(style.getAttribute('alignment')).toBe('left')
  expect(title.querySelector('adjust-transform')?.getAttribute('position')).toBe('0 -25')
})

it('exports a retimed clip with exact source endpoints and separate audio controls', () => {
  const xml = parse({
    version: 1,
    clips: [
      {
        ...video,
        start: 0,
        speed: 2,
        volume: 0.5,
        opacity: 0.75,
        fadeIn: 0.2,
        fadeOut: 0.5,
      },
      { ...video, id: 'muted', start: 1.5, muted: true },
    ],
  })
  const [first, second] = xml.querySelector('sequence > spine')!.children
  expect(first.getAttribute('duration')).toBe('45/30s')
  expect(
    Array.from(first.querySelectorAll('timept')).map((point) => [
      point.getAttribute('time'),
      point.getAttribute('value'),
    ]),
  ).toEqual([
    ['0s', '2s'],
    ['45/30s', '5s'],
  ])
  expect(first.querySelector('adjust-blend')?.getAttribute('amount')).toBe('0.75')
  expect(first.querySelector('adjust-volume')?.getAttribute('amount')).toBe('-6.021dB')
  expect(second.getAttribute('srcEnable')).toBe('video')
  expect(first.querySelector('adjust-volume fadeIn')?.getAttribute('duration')).toBe('6/30s')
  expect(first.querySelector('adjust-volume fadeOut')?.getAttribute('duration')).toBe('15/30s')
})

it('keeps NTSC source timing separate from a 25 fps project and its connected clips', () => {
  const rate = videoRate({
    codec_type: 'video',
    avg_frame_rate: '0/0',
    r_frame_rate: '30000/1001',
    nb_frames: '360',
  })!
  expect(rate).toEqual({ timebase: 30, ntsc: true, frames: 360 })
  const xml = new DOMParser().parseFromString(
    finalCutXml(
      {
        version: 1,
        frameRate: 25,
        clips: [
          { ...video, in: 1.001 },
          { ...video, kind: 'audio', id: 'sound', start: 1.4 },
        ],
      },
      'NTSC',
      audioSources,
      new Map([[video.source.url, rate]]),
    ),
    'application/xml',
  )
  const source = xml.querySelector('asset')!
  expect(xml.getElementById(source.getAttribute('format')!)?.getAttribute('frameDuration')).toBe(
    '1001/30000s',
  )
  expect(source.getAttribute('duration')).toBe('360360/30000s')
  const primary = xml.querySelector('spine > asset-clip')!
  expect(primary.getAttribute('start')).toBe('30030/30000s')
  expect(primary.querySelector('asset-clip')?.getAttribute('offset')).toBe('1050750/750000s')
})
