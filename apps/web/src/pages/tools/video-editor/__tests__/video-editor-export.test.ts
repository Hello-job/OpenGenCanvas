import type * as VideoEngine from '@/lib/media/video/engine'
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { exportEdit } from '../runtime/export-video'
import { createSubtitle } from '@/components/video-editor/utils/subtitles'
import { textOverlay } from '@/components/video-editor/rendering/draw-text'
import type { MediaClip, VideoEditDocument } from '@/components/video-editor/types'
const engine = vi.hoisted(() => ({
  exec: vi.fn<(args: string[]) => Promise<number>>(),
  writeFile: vi.fn<(name: string, bytes: Uint8Array | string) => void>(),
  readFile: vi.fn<(name: string) => Promise<string | Uint8Array>>(),
  deleteFile: vi.fn<(name: string) => void>(),
  on: vi.fn<
    (event: string, listener: (data: { time: number } | { message: string }) => void) => void
  >(),
  off: vi.fn<(event: string) => void>(),
}))
vi.mock('@/lib/media/video/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof VideoEngine>()),
  withVideoEngine: async (
    _url: string,
    signal: AbortSignal,
    run: (engine: unknown, signal: AbortSignal) => Promise<unknown>,
  ) => {
    signal.throwIfAborted()
    return run(engine, signal)
  },
}))
vi.mock('@/components/video-editor/rendering/draw-text', () => ({
  textOverlay: vi.fn<typeof textOverlay>(async () => new Uint8Array([137, 80, 78, 71])),
}))
const video: MediaClip = {
  id: 'v',
  kind: 'video',
  source: {
    id: 'n',
    url: 'https://media.test/video.mp4',
    label: 'Video',
    kind: 'video',
    duration: 5,
    width: 3840,
    height: 2160,
  },
  start: 0,
  in: 1,
  out: 5,
  speed: 2,
  volume: 0.5,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
}
const doc: VideoEditDocument = {
  version: 1,
  clips: [
    video,
    { ...video, id: 'silent', start: 2 },
    { ...video, id: 'a', kind: 'audio', start: 0.5, fadeIn: 0.2, fadeOut: 0.3 },
    {
      id: 'text',
      kind: 'text',
      start: 0.25,
      duration: 1,
      text: "中文: '字幕'",
      fontSize: 48,
      color: '#ffffff',
      x: 0.5,
      y: 0.8,
    },
  ],
}
beforeEach(() => {
  vi.resetAllMocks()
  engine.exec.mockResolvedValue(0)
  engine.readFile.mockImplementation(async (name: string) =>
    name === 'probe.txt' ? '0\n' : new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('media')),
  )
})
afterEach(() => vi.unstubAllGlobals())
describe('video editor export', () => {
  it('applies the clip’s visual adjustment before mixing with the project background', async () => {
    await exportEdit(
      {
        version: 1,
        clips: [
          {
            ...video,
            opacity: 0.6,
            colorAdjustment: { exposure: 1, contrast: 20, saturation: -100 },
          },
        ],
      },
      new AbortController().signal,
      vi.fn(),
    )

    const normalization = engine.exec.mock.calls.find(([args]) => args.at(-1) === 'part-0.mp4')![0]
    const filter = normalization[normalization.indexOf('-filter_complex') + 1] as string
    expect(filter).toContain(
      "lutrgb=r='clip((clip(val*2,0,maxval)-maxval/2)*1.2+maxval/2,0,maxval)'",
    )
    expect(filter).toContain('colorchannelmixer=rr=0.213:rg=0.715:rb=0.072')
    expect(filter).toContain('aa=0.6[scaled]')
  })

  it('encodes a trimmed still as repeated frames with a silent main audio stream', async () => {
    const still: MediaClip = {
      ...video,
      source: {
        ...video.source,
        kind: 'image',
        url: 'https://media.test/still.png',
      },
    }
    await exportEdit({ version: 1, clips: [still] }, new AbortController().signal, vi.fn())

    const commands = engine.exec.mock.calls.map(([args]) => args as string[])
    expect(commands[0].at(-1)).toBe('part-0.mp4')
    expect(commands[0]).not.toContain('-ss')
    expect(commands[0]).toContain('anullsrc=r=48000:cl=stereo')
    expect(commands[0].join(' ')).toContain('tpad=stop_mode=clone:stop_duration=2')
    expect(commands.at(-1)?.join(' ')).toContain('-t 2')
  })

  it('reports progress during a long clip and releases progress listeners on failure', async () => {
    const listeners = new Map<string, (event: { time: number }) => void>()
    engine.on.mockImplementation((event, listener) => listeners.set(event, listener))
    engine.off.mockImplementation((event) => listeners.delete(event))
    const progress = vi.fn<(time: number) => void>()
    engine.exec.mockImplementation(async (args: string[]) => {
      if (args.at(-1) === 'part-0.mp4') {
        listeners.get('progress')?.({ time: 1_000_000 })
        return 1
      }
      return 0
    })
    await expect(
      exportEdit({ version: 1, clips: [video] }, new AbortController().signal, progress, {
        resolution: 720,
        format: 'mp4',
      }),
    ).rejects.toThrow('Video composition failed')
    expect(progress).toHaveBeenLastCalledWith(33)
    expect(listeners.has('progress')).toBe(false)
  })
  it('builds normalization, concatenation, audio mix and text overlay commands', async () => {
    const result = await exportEdit(doc, new AbortController().signal, vi.fn())
    expect(result).toMatchObject({ width: 1920, height: 1080 })
    expect(result.blob.type).toBe('video/mp4')
    expect(result.blob.size).toBeGreaterThan(0)
    const commands = engine.exec.mock.calls
      .map(([args]) => args as string[])
      .filter((args) => !args.includes('null'))
    expect(commands[0]).toEqual(expect.arrayContaining(['-ss', '1', '-t', '4', 'libx264', 'aac']))
    expect(commands[0].join(' ')).toContain('setpts=(PTS-STARTPTS)/2')
    expect(commands[0].join(' ')).toContain('scale=1920:1080')
    expect(commands[2]).toEqual(expect.arrayContaining(['concat', 'copy', 'base.mp4']))
    expect(commands[3].join(' ')).toContain('adelay=500:all=1')
    expect(commands[3].join(' ')).toContain('amix=inputs=2')
    expect(commands[3]).toContain('overlays.ffconcat')
    expect(engine.writeFile).toHaveBeenCalledWith(
      'overlays.ffconcat',
      expect.stringContaining('duration 0.250000'),
      expect.any(Object),
    )
    expect(engine.writeFile).toHaveBeenCalledWith(
      'overlays.ffconcat',
      expect.stringContaining('duration 1.000000'),
      expect.any(Object),
    )
    expect(commands[3].join(' ')).not.toContain('中文')
    expect(engine.deleteFile).toHaveBeenCalledWith('part-0.mp4')
  })
  it('supplies silence for a source without audio', async () => {
    engine.exec.mockImplementation(async (args: string[]) => {
      if (args.includes('null')) {
        const listener = engine.on.mock.calls.find(([event]) => event === 'log')?.[1]
        listener?.({ message: "Stream map '0:a:0' matches no streams." })
        return 1
      }
      return 0
    })
    await exportEdit({ version: 1, clips: [video] }, new AbortController().signal, vi.fn())
    expect(engine.exec.mock.calls[1][0]).toContain('anullsrc=r=48000:cl=stereo')
  })
  it('rejects failed encoding and failed source requests', async () => {
    engine.exec.mockResolvedValueOnce(0).mockResolvedValueOnce(1)
    await expect(exportEdit(doc, new AbortController().signal, vi.fn())).rejects.toThrow(
      'composition failed',
    )
    engine.exec.mockResolvedValue(0)
    vi.mocked(fetch).mockResolvedValue(new Response('', { status: 403 }))
    await expect(exportEdit(doc, new AbortController().signal, vi.fn())).rejects.toThrow(
      'fetch failed',
    )
  })
  it('does not start encoding after cancellation or with no main track', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(exportEdit(doc, controller.signal, vi.fn())).rejects.toMatchObject({
      name: 'AbortError',
    })
    await expect(
      exportEdit({ version: 1, clips: [] }, new AbortController().signal, vi.fn()),
    ).rejects.toThrow('No video')
    expect(engine.exec).not.toHaveBeenCalled()
  })
})

it('uses one sequential overlay stream for many subtitles and skips hidden subtitle tracks', async () => {
  const cues = [createSubtitle('s1', 'First', 0.5, 0.5), createSubtitle('s2', 'Second', 1.5, 0.5)]
  await exportEdit({ version: 1, clips: [video, ...cues] }, new AbortController().signal, vi.fn())
  const command = engine.exec.mock.calls.at(-1)![0] as string[]
  expect(command.filter((arg) => arg === '-i')).toHaveLength(2)
  expect(command.join(' ')).toContain('[0:v][1:v]overlay=0:0:eof_action=pass:repeatlast=0')
  expect(vi.mocked(textOverlay).mock.calls.map(([clips]) => clips)).toEqual([
    [],
    [cues[0]],
    [],
    [cues[1]],
    [],
  ])
  engine.exec.mockClear()
  vi.mocked(textOverlay).mockClear()
  await exportEdit(
    {
      version: 1,
      clips: [video, ...cues],
      tracks: { subtitles: { hidden: true } },
    },
    new AbortController().signal,
    vi.fn(),
  )
  expect(textOverlay).not.toHaveBeenCalled()
  expect(engine.exec.mock.calls.at(-1)![0]).not.toContain('overlays.ffconcat')
})

it('cancels while preparing subtitle frames before rendering more images or encoding', async () => {
  const controller = new AbortController()
  vi.mocked(textOverlay).mockImplementationOnce(async () => {
    controller.abort()
    return new Uint8Array([1])
  })
  await expect(
    exportEdit(
      { version: 1, clips: [video, createSubtitle('s', 'Text', 0, 1)] },
      controller.signal,
      vi.fn(),
    ),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(engine.exec.mock.calls.at(-1)![0]).toContain('base.mp4')
  expect(engine.writeFile).not.toHaveBeenCalledWith(
    'overlays.ffconcat',
    expect.anything(),
    expect.anything(),
  )
})

describe('track and transform export', () => {
  it('renders hidden main video black, mutes it, and skips hidden text and audio', async () => {
    await exportEdit(
      {
        ...doc,
        tracks: {
          video: { hidden: true, muted: true },
          text: { hidden: true },
          a: { muted: true },
        },
      },
      new AbortController().signal,
      vi.fn(),
    )
    const commands = engine.exec.mock.calls.map(([args]) => (args as string[]).join(' '))
    expect(commands[1]).toContain('drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill')
    expect(commands[1]).toContain('volume=0')
    expect(commands.at(-1)).toContain('amix=inputs=1')
    expect(commands.at(-1)).not.toContain('gte(t')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('exports the same centered scale and position used by preview', async () => {
    await exportEdit(
      {
        version: 1,
        clips: [{ ...video, transform: { x: 0.6, y: 0.5, scale: 0.5 } }],
      },
      new AbortController().signal,
      vi.fn(),
    )
    const command = engine.exec.mock.calls[1][0].join(' ')
    expect(command).toContain('scale=960:540')
    expect(command).toContain('overlay=x=672:y=270')
  })
})

it.each([480, 720, 1080] as const)('uses the selected %ip output bound', async (resolution) => {
  const result = await exportEdit(
    { version: 1, clips: [video] },
    new AbortController().signal,
    vi.fn(),
    { resolution, format: 'mp4' },
  )
  expect(result.height).toBe(resolution)
  expect(result.width).toBe(Math.floor((resolution * 16) / 9 / 2) * 2)
  expect(engine.exec.mock.calls[1][0].join(' ')).toContain(`scale=${result.width}:${result.height}`)
})
it('writes a MOV container with the matching media type', async () => {
  const result = await exportEdit(
    { version: 1, clips: [video] },
    new AbortController().signal,
    vi.fn(),
    { resolution: 720, format: 'mov' },
  )
  expect(engine.exec.mock.calls.at(-1)![0].at(-1)).toBe('output.mov')
  expect(engine.readFile).toHaveBeenCalledWith('output.mov', 'binary', expect.any(Object))
  expect(result.blob.type).toBe('video/quicktime')
})

it('reuses adjacent video inputs, probes once per source, and shares repeated audio files', async () => {
  const audio: MediaClip = {
    ...video,
    id: 'a1',
    kind: 'audio',
    source: {
      ...video.source,
      kind: 'audio',
      url: 'https://media.test/music.mp3',
    },
  }
  await exportEdit(
    {
      version: 1,
      clips: [video, { ...video, id: 'v2', start: 2 }, audio, { ...audio, id: 'a2', start: 1 }],
    },
    new AbortController().signal,
    vi.fn(),
  )
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(engine.exec.mock.calls.filter(([args]) => args.includes('null'))).toHaveLength(1)
  const args = engine.exec.mock.calls.at(-1)![0] as string[]
  expect(args.filter((arg) => arg === 'audio-1')).toHaveLength(2)
  expect(args.join(' ')).toContain('amix=inputs=3')
})

it('preserves split fade timing in the export filter', async () => {
  const { audioFilters } = await import('../runtime/export-video')
  const { splitClip } = await import('@/components/video-editor/utils/timeline')
  const clip: MediaClip = {
    ...video,
    kind: 'audio',
    in: 0,
    out: 10,
    speed: 1,
    volume: 1,
    fadeIn: 4,
  }
  const split = splitClip({ version: 1, clips: [clip] }, clip.id, 2, 'right')
  expect(audioFilters(split.clips[1] as MediaClip)).toContain('min(1,max(0,(t*1+2)/4))')
})

it('omits zero-length fades and needless tempo processing at normal speed', async () => {
  const { audioFilters } = await import('../runtime/export-video')
  const filter = audioFilters({ ...video, speed: 1, fadeIn: 0, fadeOut: 0 })
  expect(filter).not.toContain('afade=')
  expect(filter).not.toContain('atempo=')
  expect(filter).toContain('volume=0.5')
})

it('centers the transition around the cut and keeps original sound and duration', async () => {
  const next: VideoEditDocument = {
    version: 1,
    aspectRatio: '9:16',
    targetDuration: 20,
    clips: [
      video,
      {
        ...video,
        id: 'next',
        start: 2,
        transition: { from: video.id, kind: 'dissolve', duration: 0.5 },
      },
    ],
  }
  const result = await exportEdit(next, new AbortController().signal, vi.fn(), {
    resolution: 720,
    format: 'mp4',
  })
  expect([result.width, result.height]).toEqual([720, 1280])
  const commands = engine.exec.mock.calls.map(([args]) => (args as string[]).join(' '))
  expect(
    commands.some(
      (s) =>
        s.includes('xfade=transition=fade:duration=0.5:offset=1.75') &&
        s.includes('start_mode=clone:start=7') &&
        s.includes('end_frame=68') &&
        s.includes('[a0][a1]concat=n=2:v=0:a=1') &&
        !s.includes('acrossfade'),
    ),
  ).toBe(true)
  expect(commands.at(-1)).toContain('-t 4')
})

it('preserves framing and opacity in the asymmetric flash curves', async () => {
  await exportEdit(
    {
      version: 1,
      aspectRatio: '1:1',
      resolution: 480,
      clips: [
        video,
        {
          ...video,
          id: 'next',
          start: 2,
          opacity: 0.5,
          transition: { from: video.id, kind: 'white', duration: 1 },
        },
      ],
    },
    new AbortController().signal,
    vi.fn(),
  )
  const graph = engine.exec.mock.calls
    .map(([args]) => args.join(' '))
    .find((s) => s.includes('xfade='))
  expect(graph).toContain('clip(1-(1-P)/0.2,0,1)')
  expect(graph).toContain('clip((1-P)/0.8,0,1)')
  const normalization = engine.exec.mock.calls
    .filter(([args]) => args.at(-1)?.startsWith('part-'))
    .map(([args]) => args.join(' '))
  expect(normalization).toHaveLength(2)
  for (const command of normalization) {
    expect(command).toContain('alphaextract')
    expect(command).toContain('-map [mask]')
  }
  expect(normalization[1]).toContain('aa=0.5')
  expect(graph).toContain('[0:v:1]format=gray')
  expect(graph).toContain('[1:v:1]format=gray')
  expect(graph).toContain('alphamerge')
  expect(graph).toContain('a3(X,Y)')
  expect(graph).toContain('b3(X,Y)')
})

it('pads both sides of a short middle clip from absolute frame boundaries without moving later cuts', async () => {
  const { composeTransitions } = await import('../runtime/export-transitions')
  const clips: MediaClip[] = [
    video,
    {
      ...video,
      id: 'mid',
      start: 2,
      in: 0,
      out: 0.31,
      speed: 1,
      transition: { from: video.id, kind: 'dissolve', duration: 0.31 },
    },
    {
      ...video,
      id: 'last',
      start: 2.31,
      transition: { from: 'mid', kind: 'slideleft', duration: 0.31 },
    },
  ]
  const exec = vi.fn<(args: string[]) => Promise<void>>().mockResolvedValue(undefined)
  await composeTransitions(clips, false, exec, 30)
  const graph = exec.mock.calls[0][0].join(' ')
  expect(graph).toContain(
    'trim=end_frame=10,tpad=start_mode=clone:start=4:stop_mode=clone:stop=-1,trim=end_frame=18',
  )
  expect(graph).toContain('duration=0.31:offset=1.845')
  expect(graph).toContain('duration=0.31:offset=2.155')
  expect(graph).toContain('[a0][a1][a2]concat=n=3:v=0:a=1')
})

it('keeps hard cuts and transitions on the same audio clock in a mixed timeline', async () => {
  const clips: MediaClip[] = [
    video,
    { ...video, id: 'mid', start: 2 },
    {
      ...video,
      id: 'last',
      start: 4,
      transition: { from: 'mid', kind: 'dissolve', duration: 1 },
    },
  ]
  await exportEdit({ version: 1, clips }, new AbortController().signal, vi.fn())
  const graph = engine.exec.mock.calls
    .map(([args]) => args.join(' '))
    .find((s) => s.includes('xfade='))
  expect(graph).toContain('[v0][v1]concat=n=2:v=1:a=0')
  expect(graph).toContain('duration=1:offset=3.5')
  expect(graph).toContain('[a0][a1][a2]concat=n=3:v=0:a=1')
  expect(engine.exec.mock.calls.at(-1)![0].join(' ')).toContain('-t 6')
})

it('keeps a hidden video track black throughout a dip to white', async () => {
  const clips: MediaClip[] = [
    video,
    {
      ...video,
      id: 'next',
      start: 2,
      transition: { from: video.id, kind: 'white', duration: 0.5 },
    },
  ]
  await exportEdit(
    { version: 1, clips, tracks: { video: { hidden: true } } },
    new AbortController().signal,
    vi.fn(),
  )
  const transition = engine.exec.mock.calls
    .map(([args]) => (args as string[]).join(' '))
    .find((s) => s.includes('xfade='))
  expect(transition).toContain('xfade=transition=fade')
  expect(transition).toContain('[a0][a1]concat=n=2:v=0:a=1')
})

it.each([
  ['windleft', '1-(X+0.5)/W', 'H-1-Y'],
  ['windright', '(X+0.5)/W', 'H-1-Y'],
  ['windup', '1-(Y+0.5)/H', 'X'],
  ['winddown', '(Y+0.5)/H', 'X'],
] as const)(
  'exports %s with the directional soft stripe mask and independent audio',
  async (kind, edge, row) => {
    const { composeTransitions } = await import('../runtime/export-transitions')
    const commands: string[][] = []
    await composeTransitions(
      [
        video,
        {
          ...video,
          id: 'b',
          start: 2,
          transition: { from: video.id, kind, duration: 0.5 },
        },
      ],
      false,
      async (args) => {
        commands.push(args)
      },
      30,
    )
    const filters = commands[0].join(' ')
    expect(filters).toContain('xfade=transition=custom')
    expect(filters).toContain(`-4*(${edge})`)
    expect(filters).toContain(`sin((${row})*12.9898)`)
    expect(filters).toContain('duration=0.5:offset=1.75')
    expect(filters).not.toContain('acrossfade')
  },
)

it('uses the saved framing, resolution and frame rate for normalized clips and transitions', async () => {
  const output = await exportEdit(
    {
      version: 1,
      aspectRatio: { width: 5, height: 4 },
      resolution: 720,
      frameRate: 50,
      clips: [
        video,
        {
          ...video,
          id: 'next',
          start: 2,
          transition: { kind: 'slideup', from: video.id, duration: 0.5 },
        },
      ],
    },
    new AbortController().signal,
    vi.fn(),
  )
  expect(output).toMatchObject({ width: 900, height: 720 })
  const commands = engine.exec.mock.calls.map(([args]) => args.join(' ')).join('\n')
  expect(commands).toContain('setsar=1,fps=50')
  expect(commands).toContain('s=900x720:r=50')
  expect(commands).toContain('fps=50,settb=AVTB')
})

it('composites graded picture-in-picture before titles and mixes its embedded audio', async () => {
  const layer: MediaClip = {
    ...video,
    id: 'layer',
    overlay: true,
    start: 0.25,
    opacity: 0.7,
    colorAdjustment: {
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 15,
      sharpen: 20,
    },
  }
  await exportEdit(
    { version: 1, clips: [video, layer, doc.clips[3]] },
    new AbortController().signal,
    vi.fn(),
  )
  const commands = engine.exec.mock.calls.map(([args]) => args.join(' '))
  expect(commands.filter((cmd) => cmd.endsWith('part-0.mp4'))).toHaveLength(1)
  expect(commands.some((cmd) => cmd.endsWith('part-1.mp4'))).toBe(false)
  expect(commands.at(-1)).toContain('lut3d=file=layer-1.cube')
  expect(commands.at(-1)).toContain('[layer1][2:v]overlay')
  expect(commands.at(-1)).toContain('adelay=250:all=1')
  expect(engine.writeFile).toHaveBeenCalledWith(
    'layer-1.cube',
    expect.stringContaining('LUT_3D_SIZE'),
  )
})

it('preserves the source alpha across texture filters before applying opacity on main and overlay clips', async () => {
  const image: MediaClip = {
    ...video,
    source: { ...video.source, kind: 'image' },
    opacity: 0.5,
    colorAdjustment: {
      exposure: 0,
      contrast: 0,
      saturation: 0,
      vignette: 50,
      grain: 70,
      sharpen: 30,
    },
  }
  await exportEdit(
    {
      version: 1,
      clips: [
        image,
        { ...image, id: 'layer', overlay: true },
        { ...image, id: 'layer2', overlay: true },
      ],
    },
    new AbortController().signal,
    vi.fn(),
  )
  const commands = engine.exec.mock.calls.map(([args]) => args.join(' ')).join('\n')
  expect(commands.match(/alphaextract/g)).toHaveLength(3)
  expect(commands.match(/alphamerge,format=rgba,colorchannelmixer=aa=0.5/g)).toHaveLength(3)
  expect(commands.match(/noise=c0s=/g)).toHaveLength(3)
  expect(new Set(commands.match(/alphaextract\[[^\]]+\]/g)).size).toBe(3)
})

it('composes a transparent overlay transition in track order and keeps its audio at the original cuts', async () => {
  const left: MediaClip = {
    ...video,
    id: 'left',
    overlay: true,
    trackId: 'top',
    start: 0.25,
    in: 0,
    out: 1,
    speed: 1,
    opacity: 0.5,
  }
  const right: MediaClip = {
    ...left,
    id: 'right',
    start: 1.25,
    transition: { from: left.id, kind: 'white', duration: 0.5 },
  }
  const other: MediaClip = { ...left, id: 'other', trackId: 'front', start: 0 }
  await exportEdit(
    { version: 1, clips: [video, right, other, left] },
    new AbortController().signal,
    vi.fn(),
  )
  const graph = engine.exec.mock.calls.at(-1)![0].join(' ')
  expect(graph).toContain('format=gbrap,premultiply=inplace=1')
  expect(graph).toContain('a3(X,Y)')
  expect(graph).toContain('b3(X,Y)')
  expect(graph).toContain('duration=0.5:offset=0.733333')
  expect(graph).toContain('overlay=format=rgb:alpha=premultiplied')
  expect(graph).toContain('[layer1][pip3]overlay')
  expect(graph).toContain('adelay=250:all=1')
  expect(graph).toContain('adelay=1250:all=1')
  expect(graph).not.toContain('acrossfade')
})

it('retains the full incoming overlay and audio when a transition straddles the main track end', async () => {
  const left: MediaClip = {
    ...video,
    id: 'left',
    overlay: true,
    trackId: 'top',
  }
  const right: MediaClip = {
    ...left,
    id: 'right',
    start: 2,
    transition: { from: left.id, kind: 'dissolve', duration: 1 },
  }
  await exportEdit(
    { version: 1, clips: [video, left, right] },
    new AbortController().signal,
    vi.fn(),
  )
  const graph = engine.exec.mock.calls.at(-1)![0].join(' ')
  expect(graph).toContain('xfade=transition=fade:duration=1:offset=1.5')
  expect(graph).toContain('adelay=2000:all=1')
  expect(graph).toContain('tpad=stop=-1:color=black,trim=end_frame=120')
  expect(graph).toContain('apad,atrim=duration=4')
})

it('pads a leading gap in both the frame and sample clocks', async () => {
  await exportEdit(
    {
      version: 1,
      freeMain: true,
      clips: [{ ...video, start: 0.25, gapBefore: 0.25 }],
    },
    new AbortController().signal,
    vi.fn(),
  )
  const graph = engine.exec.mock.calls.map(([args]) => args.join(' ')).join(' ')
  expect(graph).toContain('tpad=start=8:color=black')
  expect(graph).toContain('adelay=12000S:all=1')
})

it('uses a black base for audio-only projects and preserves the delayed track', async () => {
  await exportEdit({ version: 1, clips: [doc.clips[2]] }, new AbortController().signal, vi.fn())
  const graph = engine.exec.mock.calls.map(([args]) => args.join(' ')).join(' ')
  expect(graph).toContain('color=black:s=')
  expect(graph).toContain('-t 2.5')
  expect(graph).toContain('adelay=500:all=1')
})

it('keeps every audio tempo stage between half and double speed', async () => {
  const { audioFilters } = await import('../runtime/export-video')
  for (const speed of [1 / 16, 0.19, 6, 16]) {
    const rates = [
      ...audioFilters({ ...video, speed, volume: 10 }).matchAll(/atempo=([\d.]+)/g),
    ].map((m) => Number(m[1]))
    expect(rates.every((v) => v >= 0.5 && v <= 2)).toBe(true)
    expect(rates.reduce((a, b) => a * b, 1)).toBeCloseTo(speed)
    expect(audioFilters({ ...video, speed, volume: 10, muted: false })).toContain('volume=10')
  }
})

it('grades the combined picture before titles, stacks timed grades in order and omits hidden rows', async () => {
  const colorAdjustment = {
    exposure: 1,
    contrast: 0,
    saturation: 0,
    formulaVersion: 1 as const,
  }
  const colorClips = ['first', 'hidden', 'second'].map((trackId, i) => ({
    id: trackId,
    trackId,
    start: i / 4,
    duration: 0.5,
    colorAdjustment,
  }))
  await exportEdit(
    { ...doc, colorClips, tracks: { hidden: { hidden: true } } },
    new AbortController().signal,
    vi.fn(),
  )
  const commands = engine.exec.mock.calls.map(([args]) => args.join(' ')).at(-1)!
  expect(commands).toContain('lut3d=file=track-grade-0.cube')
  expect(commands).not.toContain('track-grade-1')
  expect(commands).toContain('[track-grade-0]split[track-grade-2-base]')
  expect(commands).toContain('gte(t,0.5)*lt(t,1)')
  expect(commands).toMatch(/\[track-grade-2\]\[\d+:v\]overlay/)
})

it.each([true, false])(
  'encodes WebM at the chosen frame rate with mute=%s without changing the project',
  async (mute) => {
    const doc = { version: 1 as const, frameRate: 30 as const, clips: [video] }
    const result = await exportEdit(doc, new AbortController().signal, vi.fn(), {
      format: 'webm',
      resolution: 720,
      frameRate: 25,
      mute,
    })
    expect(result.blob.type).toBe('video/webm')
    expect(doc.frameRate).toBe(30)
    expect(engine.exec.mock.calls.some(([args]) => args.join(' ').includes('fps=25'))).toBe(true)
    const command = engine.exec.mock.calls.at(-1)![0]
    expect(command.at(-1)).toBe('output.webm')
    expect(command).toContain('libvpx')
    expect(command).toContain(mute ? '-an' : 'opus')
    expect(command.includes('[aout]')).toBe(!mute)
  },
)

it('exports legacy captions in clip order above grades even when the old timeline showed them below', async () => {
  const a = { ...createSubtitle('a', 'A', 0, 2), trackId: 'a' }
  const b = { ...createSubtitle('b', 'B', 0, 2), trackId: 'b' }
  await exportEdit(
    {
      version: 1,
      clips: [video, a, b],
      tracks: { a: { colorTracksAbove: 1 } },
      colorClips: [
        {
          id: 'grade',
          trackId: 'grade',
          start: 0,
          duration: 2,
          colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
        },
      ],
    },
    new AbortController().signal,
    vi.fn(),
  )
  expect(vi.mocked(textOverlay).mock.calls[0][0]).toEqual([a, b])
  expect(engine.exec.mock.calls.at(-1)![0].join(' ')).toContain('[track-grade-0][1:v]overlay=')
})

it('places titles below and above an overlay with a grade in between', async () => {
  const lower = createSubtitle('lower', 'Lower', 0, 1)
  const pip = { ...video, id: 'pip', overlay: true }
  await exportEdit(
    {
      version: 1,
      clips: [video, doc.clips[3], lower, pip],
      trackOrder: ['text', 'pip', 'color', 'subtitles', 'video'],
      colorClips: [
        {
          id: 'grade',
          trackId: 'color',
          start: 0,
          duration: 1,
          colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
        },
      ],
    },
    new AbortController().signal,
    vi.fn(),
  )
  const graph = engine.exec.mock.calls.at(-1)![0].join(' ')
  expect(graph).toMatch(
    /\[0:v\]\[\d+:v\]overlay=.*\[track-grade-0-base\].*\[track-grade-0\]\[pip\d+\]overlay=.*\[layer\d+\]\[\d+:v\]overlay=/,
  )
  expect(
    new Set(
      engine.writeFile.mock.calls
        .map(([file]) => file)
        .filter((file) => file.endsWith('.ffconcat')),
    ).size,
  ).toBe(2)
})
