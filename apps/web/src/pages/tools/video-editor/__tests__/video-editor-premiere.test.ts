// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import type { MediaClip, VideoEditDocument } from '@/components/video-editor/types'
import { exportTimeline } from '../runtime/export-timeline-archive'

// jsdom 的 TextEncoder 来自 Node，转换为与 ZIP 库同一环境的字节数组。
vi.hoisted(() => {
  const Encoder = TextEncoder
  vi.stubGlobal(
    'TextEncoder',
    class extends Encoder {
      override encode(value?: string) {
        return new Uint8Array(super.encode(value))
      }
    },
  )
})

vi.mock('@/lib/media/video/engine', () => ({
  withVideoEngine: async (
    _url: string,
    signal: AbortSignal,
    run: (engine: unknown, signal: AbortSignal) => Promise<unknown>,
  ) =>
    run(
      {
        ffprobe: async () => 0,
        readFile: async () =>
          JSON.stringify({
            streams: [
              { codec_type: 'video', avg_frame_rate: '24/1', nb_frames: '240' },
              { codec_type: 'audio', channels: 2, sample_rate: '44100' },
            ],
          }),
      },
      signal,
    ),
}))

const video: MediaClip = {
  id: 'v',
  kind: 'video',
  source: {
    kind: 'video',
    id: 'source',
    url: 'https://media.test/file.mp4?temporary=1',
    label: 'A & <B>',
    duration: 10,
    width: 1280,
    height: 720,
  },
  start: 0,
  in: 1,
  out: 5,
  speed: 2,
  volume: 0.5,
  muted: true,
  fadeIn: 0,
  fadeOut: 0,
}
const doc: VideoEditDocument = {
  version: 1,
  importedSources: [JSON.stringify(['unused', 'blob:private-local-source'])],
  clips: [
    video,
    {
      ...video,
      id: 'v2',
      start: 1.5,
      transition: { from: 'v', kind: 'black', duration: 0.5 },
    },
    { ...video, id: 'audio', kind: 'audio', muted: false, start: 0.5 },
    {
      ...video,
      id: 'image',
      overlay: true,
      source: {
        ...video.source,
        kind: 'image',
        id: 'img',
        url: 'https://media.test/still',
      },
      speed: 1,
      in: 0,
      out: 1,
    },
    {
      id: 'text',
      kind: 'text',
      start: 0.125,
      duration: 1.1,
      text: '字幕',
      fontSize: 32,
      color: '#fff',
      x: 0.5,
      y: 0.5,
    },
  ],
}
afterEach(() => vi.unstubAllGlobals())

function mockObjectUrls() {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = () => 'blob:media'
      static revokeObjectURL = vi.fn<(url: string) => void>()
    },
  )
}

it('packages shared media once and preserves editable cuts, layers, audio channels and subtitle timing', async () => {
  mockObjectUrls()
  const fetchMedia = vi.fn<(url: string) => Promise<Response>>(
    async (url: string) =>
      new Response(new Uint8Array([1, 2, 3]), {
        headers: {
          'Content-Type': url.endsWith('still') ? 'image/png' : 'video/mp4',
        },
      }),
  )
  vi.stubGlobal('fetch', fetchMedia)
  const files = unzipSync(
    await exportTimeline(doc, 'A & B', 'premiere', 'notes', new AbortController().signal),
  )
  expect(fetchMedia).toHaveBeenCalledTimes(2)
  expect(files['Resources/media-1.mp4']).toEqual(new Uint8Array([1, 2, 3]))
  expect(files['Resources/media-2.png']).toBeDefined()
  expect(JSON.parse(strFromU8(files['asset_manifest.json']))).toHaveLength(2)
  expect(strFromU8(files['timeline.json'])).not.toContain('temporary=1')
  expect(strFromU8(files['timeline.json'])).not.toContain('blob:private-local-source')
  expect(strFromU8(files['Captions/track-1.srt'])).toContain(
    '00:00:00,125 --> 00:00:01,225\r\n字幕',
  )
  const xml = new DOMParser().parseFromString(strFromU8(files['timeline.xml']), 'application/xml')
  expect(xml.querySelector('parsererror')).toBeNull()
  expect(xml.querySelector('sequence > name')?.textContent).toBe('A & B')
  expect(xml.querySelector('sequence > duration')?.textContent).toBe('105')
  const tracks = xml.querySelectorAll('sequence > media > video > track')
  expect(tracks).toHaveLength(3)
  expect(tracks[2].querySelector('stillframe')?.textContent).toBe('TRUE')
  expect(tracks[0].querySelector('clipitem > name')?.textContent).toBe('A & <B>')
  expect(tracks[0].querySelector('clipitem > in')?.textContent).toBe('15')
  expect(tracks[1].querySelector('clipitem > start')?.textContent).toBe('45')
  expect(xml.querySelectorAll('file > pathurl')).toHaveLength(2)
  expect(xml.querySelector('file audio samplerate')?.textContent).toBe('44100')
  expect(xml.querySelector('file > rate > timebase')?.textContent).toBe('24')
  expect(xml.querySelector('file > duration')?.textContent).toBe('240')
  expect(xml.querySelector('file video timebase')?.textContent).toBe('24')
  expect(xml.querySelector('sequence > rate > timebase')?.textContent).toBe('30')
  expect(xml.querySelector('numOutputChannels')).toBeNull()
  expect(xml.querySelectorAll('outputs group channel')).toHaveLength(2)
  const audio = xml.querySelectorAll('sequence > media > audio > track > clipitem')
  expect(audio).toHaveLength(6)
  expect(
    [...audio].filter((item) => item.querySelector('enabled')?.textContent === 'FALSE'),
  ).toHaveLength(4)
  expect(
    [...audio].filter((item) => item.querySelector('trackindex')?.textContent === '2'),
  ).toHaveLength(3)
})

it('stops on cancellation and rejects missing media instead of downloading a partial project', async () => {
  const fetchMedia = vi.fn<(url: string) => Promise<Response>>(
    async () => new Response(null, { status: 404 }),
  )
  vi.stubGlobal('fetch', fetchMedia)
  await expect(
    exportTimeline(doc, 'Test', 'premiere', '', AbortSignal.abort()),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetchMedia).not.toHaveBeenCalled()
  await expect(
    exportTimeline(doc, 'Test', 'premiere', '', new AbortController().signal),
  ).rejects.toThrow('404')
})

it('includes the Premiere timeline, its media and captions in the XML download', async () => {
  mockObjectUrls()
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(new Uint8Array([1]), {
          headers: {
            'Content-Type': url.endsWith('still') ? 'image/png' : 'video/mp4',
          },
        }),
    ),
  )
  const signal = new AbortController().signal
  const xmlPackage = unzipSync(
    await exportTimeline(doc, 'Test', 'xml', 'XML import instructions', signal),
  )
  const premierePackage = unzipSync(await exportTimeline(doc, 'Test', 'premiere', '', signal))
  const materials = unzipSync(await exportTimeline(doc, 'Test', 'materials', '', signal))
  const timeline = strFromU8(xmlPackage['timeline.xml'])
  const xml = new DOMParser().parseFromString(timeline, 'application/xml')
  expect(xml.documentElement.nodeName).toBe('xmeml')
  expect(xmlPackage['timeline.xml']).toEqual(premierePackage['timeline.xml'])
  expect(xmlPackage['relink.html']).toEqual(premierePackage['relink.html'])
  const page = new DOMParser().parseFromString(strFromU8(xmlPackage['relink.html']), 'text/html')
  expect(page.querySelector('a[download]')?.getAttribute('download')).toBe('timeline-local.xml')
  expect(JSON.parse(page.querySelector('#timeline')!.textContent!)).toBe(timeline)
  expect(timeline).not.toContain('temporary=1')
  expect(xmlPackage['Captions/track-1.srt']).toBeDefined()
  expect(strFromU8(xmlPackage['README.txt'])).toBe('XML import instructions')
  expect(materials['timeline.xml']).toBeUndefined()
  const urls = [...xml.querySelectorAll('file > pathurl')]
  expect(urls).toHaveLength(2)
  for (const url of urls) {
    const root = 'file:///Users/editor/Downloads/My%20Project/'
    const resolved = new URL(url.textContent!, root + 'timeline.xml')
    expect(resolved.href.startsWith(root + 'Resources/')).toBe(true)
    const path = resolved.href.slice(root.length)
    expect(xmlPackage[path]).toEqual(new Uint8Array([1]))
    expect(xmlPackage[path]).toEqual(materials[path])
  }
})

it('maps a slow clip to its original frames without exceeding the retimed duration', async () => {
  const { premiereXml } = await import('../utils/export-premiere')
  const slow = {
    ...video,
    source: { ...video.source, duration: 4, url: 'Resources/media-1.mp4' },
    out: 4,
    speed: 0.5,
    muted: false,
    fadeIn: 0.5,
    fadeOut: 1,
    transform: { x: 0.5, y: 0.5, scale: 1, scaleY: 0.75 },
  }
  const xml = new DOMParser().parseFromString(
    premiereXml(
      { version: 1, frameRate: 24, clips: [slow] },
      'Slow',
      new Map([[slow.source.url, { channels: 1, sampleRate: 48000 }]]),
    ),
    'application/xml',
  )
  expect(xml.querySelector('file > duration')?.textContent).toBe('96')
  const items = xml.querySelectorAll('track > clipitem')
  expect(items).toHaveLength(2)
  for (const item of items) {
    expect(item.querySelector(':scope > duration')?.textContent).toBe('192')
    expect(item.querySelector('in')?.textContent).toBe('48')
    expect(item.querySelector('out')?.textContent).toBe('192')
    expect(item.querySelector('end')?.textContent).toBe('144')
    const graph = [...item.querySelectorAll('parameter')].find(
      (p) => p.querySelector('parameterid')?.textContent === 'graphdict',
    )!
    expect(
      [...graph.querySelectorAll('keyframe')].map((k) => [
        k.querySelector('when')?.textContent,
        k.querySelector('value')?.textContent,
      ]),
    ).toEqual([
      ['0', '0'],
      ['48', '24'],
      ['192', '96'],
    ])
    expect(graph.querySelector('speedkfin')?.textContent).toBe('TRUE')
    expect(graph.querySelector('speedkfout')?.textContent).toBe('TRUE')
  }
  expect([...items[0].querySelectorAll('effectid')].map((e) => e.textContent)).toContain(
    'deformation',
  )
  const aspect = [...items[0].querySelectorAll('parameter')].find(
    (p) => p.querySelector('parameterid')?.textContent === 'aspect',
  )!
  expect(Number(aspect.querySelector('value')?.textContent)).toBeCloseTo(-100 / 3)
  const level = [...items[1].querySelectorAll('parameter')].find(
    (p) => p.querySelector('parameterid')?.textContent === 'level',
  )!
  expect([...level.querySelectorAll('when')].map((k) => k.textContent)).toEqual([
    '48',
    '60',
    '168',
    '192',
  ])
})

it('excludes hidden subtitles and hidden tracks from SRT without deleting the edit', async () => {
  const cue = doc.clips.at(-1)!
  if (cue.kind !== 'text') throw new Error('Missing text fixture')
  const files = unzipSync(
    await exportTimeline(
      {
        version: 1,
        tracks: { secret: { hidden: true } },
        clips: [
          { ...cue, textType: 'subtitle' },
          {
            ...cue,
            textType: 'subtitle',
            id: 'hidden',
            hidden: true,
            text: 'hidden',
          },
          { ...cue, id: 'title', trackId: 'secret', text: 'secret' },
        ],
      },
      'Visible',
      'materials',
      '',
      new AbortController().signal,
    ),
  )
  expect(Object.keys(files).filter((k) => k.endsWith('.srt'))).toEqual(['Captions/track-1.srt'])
  expect(strFromU8(files['Captions/track-1.srt'])).toContain(cue.text)
  expect(strFromU8(files['Captions/track-1.srt'])).not.toContain('hidden')
  expect(JSON.parse(strFromU8(files['timeline.json'])).clips).toHaveLength(3)
})

it.each([
  ['resolve', 'timeline.xml', '<xmeml'],
  ['final-cut', 'timeline.fcpxml', '<fcpxml'],
  ['jianying', 'draft_content.json', '"tracks"'],
] as const)(
  'packages importable %s timelines with the local source and captions',
  async (format, path, marker) => {
    mockObjectUrls()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1]), {
            headers: { 'Content-Type': 'video/mp4' },
          }),
      ),
    )
    const files = unzipSync(
      await exportTimeline(
        { ...doc, clips: [video, doc.clips.at(-1)!] },
        'Test',
        format,
        'import instructions',
        new AbortController().signal,
      ),
    )
    const timeline = strFromU8(files[path])
    expect(timeline).toContain(marker)
    expect(timeline).toContain('Resources/media-1.mp4')
    expect(timeline).not.toContain('temporary=1')
    expect(files['Resources/media-1.mp4']).toBeDefined()
    expect(files['Captions/track-1.srt']).toBeDefined()
    expect(strFromU8(files['README.txt'])).toBe('import instructions')
  },
)

it('writes the project timebase, frame counts and custom canvas to Premiere XML', async () => {
  const { premiereXml } = await import('../utils/export-premiere')
  const xml = premiereXml(
    {
      ...doc,
      clips: [video],
      frameRate: 24,
      resolution: 720,
      aspectRatio: { width: 5, height: 4 },
    },
    'Test',
    new Map(),
  )
  expect(xml).toContain('<timebase>24</timebase>')
  expect(xml).not.toContain('<timebase>30</timebase>')
  expect(xml).toContain('<start>0</start><end>48</end>')
  expect(xml).toContain('<width>900</width><height>720</height>')
})

it('keeps both halves of a centered transition on the same editable Premiere track', async () => {
  const { premiereXml } = await import('../utils/export-premiere')
  const xml = new DOMParser().parseFromString(
    premiereXml(
      {
        version: 1,
        clips: [
          video,
          {
            ...video,
            id: 'next',
            start: 2,
            transition: { from: video.id, kind: 'white', duration: 1 },
          },
        ],
      },
      'Test',
      new Map(),
    ),
    'application/xml',
  )
  expect(xml.querySelector('sequence > duration')?.textContent).toBe('120')
  expect(xml.querySelectorAll('sequence > media > video > track')).toHaveLength(1)
  const items = xml.querySelectorAll('track > clipitem')
  expect(items[0].querySelector('end')?.textContent).toBe('60')
  expect(items[1].querySelector('start')?.textContent).toBe('60')
  expect(items[1].querySelector('end')?.textContent).toBe('120')
  expect(xml.querySelector('sequence > marker > name')?.textContent).toBe('white')
})

it('uses source handles for centered dissolves without moving audio cuts', async () => {
  const { premiereXml } = await import('../utils/export-premiere')
  const first = { ...video, speed: 1, in: 0, out: 2 }
  const xml = new DOMParser().parseFromString(
    premiereXml(
      {
        version: 1,
        clips: [
          first,
          {
            ...first,
            id: 'second',
            start: 2,
            in: 2,
            out: 4,
            transition: { from: first.id, kind: 'dissolve', duration: 1 },
          },
        ],
      },
      'Dissolve',
      new Map([[video.source.url, { channels: 1, sampleRate: 48000 }]]),
    ),
    'application/xml',
  )
  const [left, tr, right] = xml.querySelector('sequence > media > video > track')!.children
  expect(tr.tagName).toBe('transitionitem')
  expect(tr.querySelector('start')?.textContent).toBe('45')
  expect(tr.querySelector('end')?.textContent).toBe('75')
  expect(left.querySelector('end')?.textContent).toBe('-1')
  expect(left.querySelector('out')?.textContent).toBe('75')
  expect(right.querySelector('start')?.textContent).toBe('-1')
  expect(right.querySelector('in')?.textContent).toBe('45')
  expect(xml.querySelector('audio track clipitem end')?.textContent).toBe('60')
})

it('exports one reusable cube and maps it to both clip and track grades', async () => {
  mockObjectUrls()
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(new Uint8Array([1]), {
        headers: { 'Content-Type': 'video/mp4' },
      }),
  )
  const colorAdjustment = {
    formulaVersion: 1,
    exposure: 0.3,
    contrast: 10,
    saturation: 0,
  } as const
  const files = unzipSync(
    await exportTimeline(
      {
        version: 1,
        clips: [{ ...video, colorAdjustment }],
        colorClips: [
          {
            id: 'grade',
            trackId: 'g',
            start: 1,
            duration: 1,
            colorAdjustment: { ...colorAdjustment },
          },
        ],
      },
      'LUT',
      'resolve',
      '',
      new AbortController().signal,
    ),
  )
  expect(Object.keys(files).filter((k) => k.endsWith('.cube'))).toEqual(['LUTs/grade-1.cube'])
  expect(strFromU8(files['LUTs/grade-1.cube']).trim().split('\n')).toHaveLength(33 ** 3 + 1)
  expect(JSON.parse(strFromU8(files['LUTs/grades.json']))).toEqual([
    { clipId: 'v', start: 0, duration: 2, path: 'LUTs/grade-1.cube' },
    { clipId: 'grade', start: 1, duration: 1, path: 'LUTs/grade-1.cube' },
  ])
})
