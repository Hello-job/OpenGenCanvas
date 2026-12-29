// @vitest-environment jsdom
import { act, useLayoutEffect, startTransition, StrictMode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useVideoEditor } from '../hooks/use-video-editor'
import { clipDuration, EMPTY_EDIT, trimClip } from '../utils/timeline'
import type {
  VideoEditDocument,
  VideoEditorOptions,
  VideoEditorServices,
  VideoEditorSource,
} from '../types'

const sources: VideoEditorSource[] = [
  {
    id: 'local-video',
    kind: 'video',
    url: 'blob:standalone-video',
    label: 'Video',
  },
  {
    id: 'local-music',
    kind: 'audio',
    url: 'blob:standalone-music',
    label: 'Music',
  },
]
const services = {
  loadSource: vi.fn<NonNullable<VideoEditorServices['loadSource']>>(
    async (source: VideoEditorSource) => ({
      ...source,
      duration: 5,
      width: 1920,
      height: 1080,
    }),
  ),
}
let root: Root
let session: ReturnType<typeof useVideoEditor>
let props: Partial<VideoEditorOptions>
let replace: (doc: VideoEditDocument) => void
const changes = vi.fn<(doc: VideoEditDocument) => void>()
function Harness() {
  const [value, setValue] = useState(EMPTY_EDIT)
  const currentSession = useVideoEditor({
    sources,
    services,
    value,
    onChange: (next) => {
      changes(next)
      setValue(next)
    },
    ...props,
  })
  useLayoutEffect(() => {
    session = currentSession
    replace = setValue
  }, [currentSession])
  return null
}
async function render(next: Partial<VideoEditorOptions> = {}) {
  props = next
  await act(async () =>
    root.render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    ),
  )
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  root = createRoot(document.createElement('div'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})
describe('controlled video editor without host providers', () => {
  it('imports connected media only and leaves the rest available for manual placement', async () => {
    await render({ autoImport: (item) => item.id === sources[0].id })
    expect(session.doc.clips).toMatchObject([{ source: { id: sources[0].id } }])
    expect(services.loadSource).toHaveBeenCalledTimes(1)
    await act(async () => session.addSource(sources[1].id))
    expect(session.doc.clips.map((clip) => clip.kind)).toEqual(['video', 'audio'])
  })

  it('keeps playback reports out of preview seeks and preserves a newer seek', async () => {
    await render()
    await act(async () => session.setTime(1))
    const initialSeek = session.seekRequest
    await act(async () => {
      startTransition(() => session.reportTime(1.9))
    })
    expect(session.time).toBe(1.9)
    expect(session.seekRequest).toBe(initialSeek)

    await act(async () => {
      startTransition(() => session.reportTime(2))
      session.setTime(1)
    })
    expect(session.time).toBe(1)
    expect(session.seekRequest.time).toBe(1)
    expect(session.seekRequest).not.toBe(initialSeek)
  })

  it('places images on the main track and lets their duration extend past import length', async () => {
    await render({
      sources: [sources[0], { id: 'still', url: 'blob:still', label: 'Still', kind: 'image' }],
    })
    await act(async () => session.addSource('local-video'))
    await act(async () => session.addSource('still'))
    const still = session.doc.clips[1]
    expect(still).toMatchObject({
      kind: 'video',
      start: 5,
      source: { kind: 'image' },
    })
    await act(async () => session.updateClip(trimClip(still, 'out', 2)))
    expect(clipDuration(session.doc.clips[1])).toBe(7)
    await act(async () => session.undo())
    expect(clipDuration(session.doc.clips[1])).toBe(5)
  })

  it('accepts local media, emits controlled edits and restores history', async () => {
    await render()
    expect(services.loadSource).not.toHaveBeenCalled()
    await act(async () => session.addSource('local-video'))
    await act(async () => session.addSource('local-music'))
    expect(session.doc.clips.map((clip) => clip.kind)).toEqual(['video', 'audio'])
    expect(changes).toHaveBeenCalledTimes(2)
    expect(session.missing).toBe(false)
    await act(async () => session.undo())
    expect(session.doc.clips).toHaveLength(1)
    await act(async () => session.redo())
    expect(session.doc.clips).toHaveLength(2)
    const external: VideoEditDocument = { version: 1, clips: [] }
    await act(async () => replace(external))
    await act(async () => session.undo())
    expect(session.doc).toBe(external)
  })
  it('auto imports each source once under StrictMode and keeps manual deletions', async () => {
    await render({ autoImport: true })
    expect(session.doc.clips).toHaveLength(2)
    expect(services.loadSource).toHaveBeenCalledTimes(2)
    await act(async () => session.commit({ ...session.doc, clips: [] }))
    expect(session.doc.clips).toHaveLength(0)
    expect(services.loadSource).toHaveBeenCalledTimes(2)
  })
  it('supplies export adapters with the document, destination, progress and cancellation', async () => {
    const onExport = vi.fn<NonNullable<VideoEditorOptions['onExport']>>(
      async ({ document, destination, signal, onProgress, settings }) => {
        expect(settings).toEqual({ resolution: 720, format: 'mov' })
        expect(document.clips).toHaveLength(1)
        expect(destination).toBe('custom-storage')
        expect(signal.aborted).toBe(false)
        onProgress(45)
      },
    )
    await render({ onExport })
    await act(async () => session.addSource('local-video'))
    let result: string | undefined
    await act(async () => {
      result = await session.exportVideo('custom-storage', {
        resolution: 720,
        format: 'mov',
      })
    })
    expect(result).toBe('custom-storage')
    expect(session.progress).toBe(100)
    expect(session.busy).toBe(null)
  })
  it.each(['document', 'source', 'readonly', 'unmount'])(
    'aborts a pending export when %s changes',
    async (reason) => {
      let signal!: AbortSignal
      const onExport: VideoEditorOptions['onExport'] = ({ signal: next }) => {
        signal = next
        return new Promise((_resolve, reject) =>
          next.addEventListener('abort', () => reject(next.reason)),
        )
      }
      await render({ onExport })
      await act(async () => session.addSource('local-video'))
      let pending!: Promise<string | undefined>
      await act(async () => {
        pending = session.exportVideo()
      })
      if (reason === 'document') await act(async () => replace({ version: 1, clips: [] }))
      if (reason === 'source') await render({ onExport, sources: [] })
      if (reason === 'readonly') await render({ onExport, readOnly: true })
      if (reason === 'unmount') {
        await act(async () => root.unmount())
        root = createRoot(document.createElement('div'))
      }
      await act(async () => {
        await pending
      })
      expect(signal.aborted).toBe(true)
    },
  )
  it('isolates document history and selection across editor instances', async () => {
    let first!: ReturnType<typeof useVideoEditor>
    let second!: ReturnType<typeof useVideoEditor>
    function Pair() {
      const [left, setLeft] = useState(EMPTY_EDIT)
      const [right, setRight] = useState(EMPTY_EDIT)
      const leftSession = useVideoEditor({
        value: left,
        onChange: setLeft,
        sources,
        services,
      })
      const rightSession = useVideoEditor({
        value: right,
        onChange: setRight,
        sources,
        services,
      })
      useLayoutEffect(() => {
        first = leftSession
        second = rightSession
      })
      return null
    }
    await act(async () => root.render(<Pair />))
    await act(async () => first.addSource('local-video'))
    expect(first.canUndo).toBe(true)
    expect(first.selected).not.toBe(null)
    expect(second.doc).toBe(EMPTY_EDIT)
    expect(second.canUndo).toBe(false)
    expect(second.selected).toBe(null)
    await act(async () => second.addSource('local-music'))
    await act(async () => first.undo())
    expect(first.doc.clips).toHaveLength(0)
    expect(second.doc.clips[0].kind).toBe('audio')
  })
  it('prevents edits and imports in read-only mode', async () => {
    await render({ readOnly: true, autoImport: true })
    await act(async () => session.addSource('local-video'))
    await act(async () => session.commit({ version: 1, clips: [] }))
    expect(changes).not.toHaveBeenCalled()
    expect(services.loadSource).not.toHaveBeenCalled()
  })
})

it('retries failed sources explicitly and after reconnect, without looping automatically', async () => {
  services.loadSource.mockRejectedValueOnce(new Error('network error'))
  await render({ autoImport: true })
  expect(session.doc.clips.map((clip) => clip.kind)).toEqual(['audio'])
  expect(session.canRetryImport).toBe(true)
  expect(services.loadSource).toHaveBeenCalledTimes(2)
  await act(async () => session.retryImport())
  expect(session.doc.clips.map((clip) => clip.kind)).toEqual(['audio', 'video'])
  expect(session.canRetryImport).toBe(false)
  expect(session.error).toBeNull()
  await act(async () => session.undo())
  await render({ autoImport: true, sources: [sources[1]] })
  await render({ autoImport: true })
  expect(services.loadSource).toHaveBeenCalledTimes(3)
})

it('allows reconnection to retry an unsuccessful import', async () => {
  services.loadSource.mockRejectedValueOnce(new Error('network error'))
  await render({ autoImport: true })
  await render({ autoImport: true, sources: [sources[1]] })
  await render({ autoImport: true })
  expect(session.doc.clips).toHaveLength(2)
  expect(services.loadSource).toHaveBeenCalledTimes(3)
  expect(session.canRetryImport).toBe(false)
})

it('guards subtitle counts for any commit without blocking edits to existing documents', async () => {
  const { createSubtitle } = await import('../utils/subtitles')
  await render()
  const cues = Array.from({ length: 500 }, (_, i) => createSubtitle(`s${i}`, 'Subtitle', i, 1))
  await act(async () => replace({ version: 1, clips: cues }))
  const full = session.doc
  await act(async () =>
    session.commit({
      ...full,
      clips: [...cues, createSubtitle('extra', 'Extra', 0, 1)],
    }),
  )
  expect(session.doc).toBe(full)
  expect(session.error).toContain('500')
  await act(async () => session.updateClip({ ...cues[0], text: 'Edited' }))
  expect(session.doc.clips[0]).toMatchObject({ text: 'Edited' })
})

it('makes a cancelled import retryable without immediately restarting it', async () => {
  const loadSource = vi.fn<NonNullable<VideoEditorServices['loadSource']>>(
    async (source: VideoEditorSource, signal: AbortSignal) => {
      if (loadSource.mock.calls.length === 1) {
        await new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          }),
        )
      }
      return { ...source, duration: 5, width: 1920, height: 1080 }
    },
  )
  await render({
    autoImport: true,
    sources: [sources[0]],
    services: { loadSource },
  })
  expect(session.busy).toBe('import')
  await act(async () => session.cancel())
  expect(session.busy).toBeNull()
  expect(session.canRetryImport).toBe(true)
  expect(loadSource).toHaveBeenCalledTimes(1)
  await act(async () => session.retryImport())
  expect(session.doc.clips).toHaveLength(1)
  expect(loadSource).toHaveBeenCalledTimes(2)
})

it('starts a new clip-local fade when the user changes a split clip fade setting', async () => {
  await render()
  await act(async () => session.addSource('local-music'))
  const clip = session.doc.clips[0]
  if (clip.kind === 'text') throw new Error('Expected audio')
  await act(async () =>
    replace({
      ...session.doc,
      clips: [{ ...clip, fadeIn: 4, in: 2, fadeRange: { in: 0, out: 5, speed: 1 } }],
    }),
  )
  const split = session.doc.clips[0]
  if (split.kind === 'text') throw new Error('Expected audio')
  await act(async () => session.updateClip({ ...split, fadeIn: 1 }))
  expect(session.doc.clips[0]).toMatchObject({
    fadeIn: 1,
    fadeRange: undefined,
  })
})

it('detaches the trimmed audio into a separately editable clip with one undo step', async () => {
  const probeAudio = vi.fn<NonNullable<VideoEditorServices['probeAudio']>>().mockResolvedValue(true)
  await render({ services: { ...services, probeAudio } })
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-video'))
  const original = session.doc.clips[1]
  if (original.kind !== 'video') throw new Error('Expected video')
  const trimmed = {
    ...original,
    in: 1,
    out: 4,
    speed: 1.5,
    volume: 0.8,
    fadeIn: 0.3,
    fadeOut: 0.2,
    fadeRange: { in: 0, out: 5, speed: 1 },
    transform: { x: 0.4, y: 0.5, scale: 0.8 },
  }
  await act(async () => session.commit({ ...session.doc, clips: [session.doc.clips[0], trimmed] }))
  changes.mockClear()

  expect(session.canSeparateAudio).toBe(true)
  await act(async () => session.separateAudio())
  expect(probeAudio).toHaveBeenCalledExactlyOnceWith(original.source.url, expect.any(AbortSignal))
  expect(changes).toHaveBeenCalledTimes(1)
  const [, mutedVideo, detached] = session.doc.clips
  expect(mutedVideo).toEqual({ ...trimmed, muted: true })
  expect(detached).toEqual({
    id: expect.any(String),
    kind: 'audio',
    audioSeparatedFrom: original.id,
    source: original.source,
    start: 5,
    in: 1,
    out: 4,
    speed: 1.5,
    volume: 0.8,
    muted: false,
    fadeIn: 0.3,
    fadeOut: 0.2,
    fadeRange: { in: 0, out: 5, speed: 1 },
  })
  expect(session.selected).toBe(detached.id)
  expect(session.missing).toBe(false)
  await act(async () => session.setSelected(original.id))
  expect(session.canSeparateAudio).toBe(false)
  await act(async () => session.separateAudio())
  expect(probeAudio).toHaveBeenCalledTimes(1)
  await act(async () => session.undo())
  expect(session.doc.clips).toHaveLength(2)
  expect(session.doc.clips[1]).toEqual(trimmed)
  await act(async () => session.redo())
  expect(session.doc.clips[2]).toEqual(detached)
})

it('distinguishes a silent video from an audio probe failure and leaves the source unmuted', async () => {
  const probeAudio = vi
    .fn<NonNullable<VideoEditorServices['probeAudio']>>()
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error('Unavailable'))
  await render({
    services: { ...services, probeAudio },
    translate: (key) => key,
  })
  await act(async () => session.addSource('local-video'))
  const original = session.doc
  await act(async () => session.separateAudio())
  expect(session.error).toBe('videoEditor.separateAudioMissing')
  expect(session.doc).toBe(original)
  await act(async () => session.separateAudio())
  expect(session.error).toBe('videoEditor.separateAudioError')
  expect(session.doc).toBe(original)
})

it.each(['cancel', 'source', 'document'] as const)(
  'ignores a late audio probe after %s',
  async (reason) => {
    let signal!: AbortSignal
    let resolve!: (value: boolean) => void
    const probeAudio: NonNullable<VideoEditorServices['probeAudio']> = (_url, next) => {
      signal = next
      return new Promise((finish) => {
        resolve = finish
      })
    }
    const configured = { ...services, probeAudio }
    await render({ services: configured })
    await act(async () => session.addSource('local-video'))
    changes.mockClear()
    let pending!: Promise<void>
    await act(async () => {
      pending = session.separateAudio()
    })
    expect(session.busy).toBe('separateAudio')
    if (reason === 'cancel') await act(async () => session.cancel())
    if (reason === 'source') await render({ services: configured, sources: [] })
    if (reason === 'document') await act(async () => replace(EMPTY_EDIT))
    expect(signal.aborted).toBe(true)
    await act(async () => {
      resolve(true)
      await pending
    })
    expect(session.busy).toBeNull()
    expect(session.error).toBeNull()
    expect(changes).not.toHaveBeenCalled()
  },
)

it('keeps linked audio through cut, paste and undo while unlinked audio stays put', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-music'))
  const [first, second, audio] = session.doc.clips
  await act(async () => session.copyClip(first, true))
  expect(session.doc.clips.map((c) => c.id)).toEqual([second.id])
  await act(async () => session.pasteClip(5))
  expect(session.doc.clips.map((c) => [c.kind, c.start])).toEqual([
    ['video', 0],
    ['video', 5],
    ['audio', 5],
  ])
  await act(async () => session.undo())
  await act(async () => session.undo())
  expect(session.doc.clips[2]).toEqual(audio)
  await act(async () => session.setLinked({ ...session.linked, audio: false }))
  await act(async () => session.copyClip(first, true))
  expect(session.doc.clips[1]).toEqual(audio)
})

it('places a picture-in-picture copy at the playhead without shifting the main track', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  const source = session.doc.clips[0]
  await act(async () => session.pasteClip(1, true, source))
  expect(session.doc.clips[0]).toEqual(source)
  expect(session.doc.clips[1]).toMatchObject({
    overlay: true,
    start: 1,
    trackId: session.selected,
    transform: { scale: 0.4 },
  })
  await act(async () => session.undo())
  expect(session.doc.clips).toEqual([source])
})

it('remaps both endpoints of a linked overlay transition when pasting before its original', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  const main = session.doc.clips[0]
  if (main.kind !== 'video') throw new Error('Expected video fixture')
  const left = { ...main, id: 'left', overlay: true, out: 1 }
  const right = {
    ...left,
    id: 'right',
    trackId: left.id,
    start: 1,
    transition: { from: left.id, kind: 'black' as const, duration: 1 },
  }
  await act(async () => session.commit({ ...session.doc, clips: [main, left, right] }))
  await act(async () => session.copyClip(main))
  await act(async () => session.pasteClip(0))
  const [, , originalLeft, originalRight, copyLeft, copyRight] = session.doc.clips
  expect(originalLeft.start).toBe(5)
  expect(originalRight).toMatchObject({
    start: 6,
    transition: right.transition,
  })
  expect(copyLeft.start).toBe(0)
  expect(copyRight).toMatchObject({
    start: 1,
    transition: { ...right.transition, from: copyLeft.id },
  })
})

it('restores the embedded sound without discarding edits to the detached track', async () => {
  await render({ services: { ...services, probeAudio: async () => true } })
  await act(async () => session.addSource('local-video'))
  const source = session.doc.clips[0]
  await act(async () => session.toggleAudioSeparation())
  const detached = session.doc.clips[1]
  if (detached.kind !== 'audio') throw new Error('Expected audio')
  await act(async () => session.updateClip({ ...detached, volume: 0.25 }))
  await act(async () => session.setSelected(source.id))
  expect(session.canRestoreAudio).toBe(true)
  await act(async () => session.toggleAudioSeparation())
  expect(session.doc.clips[0]).toMatchObject({ muted: false })
  expect(session.doc.clips[1]).toMatchObject({ volume: 0.25 })
  await act(async () => session.undo())
  expect(session.doc.clips[0]).toMatchObject({ muted: true })
})

it('keeps playback running for track mute and visibility changes', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  await act(async () => session.setPlaying(true))
  await act(async () =>
    session.commit({
      ...session.doc,
      tracks: { video: { muted: true, hidden: true } },
    }),
  )
  expect(session.playing).toBe(true)
})

it('cuts and pastes a selection once, preserving transition endpoints and linked audio', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-music'))
  const [a, b, sound] = session.doc.clips
  if (b.kind !== 'video') throw new Error('Expected video')
  await act(async () =>
    session.commit({
      ...session.doc,
      clips: [a, { ...b, transition: { kind: 'white', duration: 1, from: a.id } }, sound],
    }),
  )
  await act(async () => session.setSelection([a.id, b.id]))
  await act(async () => session.copyClip(undefined, true))
  expect(session.doc.clips).toHaveLength(0)
  changes.mockClear()
  await act(async () => session.pasteClip(0))
  expect(changes).toHaveBeenCalledOnce()
  const [first, second] = session.doc.clips
  expect(first.id).not.toBe(a.id)
  expect(second).toMatchObject({
    transition: { from: first.id, kind: 'white', duration: 1 },
  })
  expect(session.doc.clips).toHaveLength(3)
  expect(session.selectedIds).toHaveLength(3)
  await act(async () => session.undo())
  expect(session.doc.clips).toHaveLength(0)
})

it('retimes following audio on its own row and refuses to overwrite a free video cut', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  const first = session.doc.clips[0]
  if (first.kind !== 'video') throw Error('missing video')
  const audio = { ...first, kind: 'audio' as const, trackId: 'sound', id: 'a' }
  await act(async () =>
    session.commit({
      version: 1,
      freeMain: true,
      clips: [first, { ...first, id: 'v2', start: 6 }, audio, { ...audio, id: 'b', start: 6 }],
    }),
  )
  await act(async () => session.updateClip({ ...first, speed: 0.5 }))
  expect(session.doc.clips[0]).toMatchObject({ speed: 1 })
  await act(async () => session.updateClip({ ...audio, speed: 0.5 }))
  expect(session.doc.clips[3].start).toBe(11)
  expect(session.doc.clips[1].start).toBe(6)
  await act(async () => session.undo())
  expect(session.doc.clips[3].start).toBe(6)
})

it('moves, cuts and pastes a hidden linked color layer, or leaves it in place when disabled', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-video'))
  const [first, second] = session.doc.clips
  const layer = {
    id: 'grade',
    trackId: 'grade-row',
    start: 5.25,
    duration: 1,
    colorAdjustment: { exposure: 0.5, contrast: 0, saturation: 0 },
  }
  await act(async () =>
    session.commit({
      ...session.doc,
      colorClips: [layer],
      tracks: { 'grade-row': { hidden: true } },
    }),
  )
  await act(async () => session.commit({ ...session.doc, clips: [second, first] }))
  expect(session.doc.colorClips?.[0].start).toBe(0.25)
  await act(async () => session.copyClip(second, true))
  expect(session.doc.colorClips).toEqual([])
  await act(async () => session.pasteClip(5))
  expect(session.doc.colorClips?.[0]).toMatchObject({
    trackId: 'grade-row',
    start: 5.25,
    duration: 1,
    colorAdjustment: layer.colorAdjustment,
  })
  expect(session.doc.colorClips?.[0].id).not.toBe(layer.id)
  expect(session.doc.tracks?.['grade-row'].hidden).toBe(true)
  await act(async () => session.setLinked({ ...session.linked, color: false }))
  await act(async () => session.removeClips(session.doc.clips[1]))
  expect(session.doc.colorClips?.[0].start).toBe(5.25)
})

it('rejects linked movements that would overwrite a neighboring color clip', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-video'))
  const [first, second] = session.doc.clips
  if (first.kind === 'text') throw new Error('Expected video')
  const grade = {
    id: 'a',
    trackId: 'grade',
    start: 1,
    duration: 2,
    colorAdjustment: { exposure: 0, contrast: 0, saturation: 0 },
  }
  await act(async () =>
    session.commit({
      ...session.doc,
      colorClips: [grade, { ...grade, id: 'b', start: 5 }],
    }),
  )
  const before = session.doc
  await act(async () => session.commit({ ...session.doc, clips: [{ ...first, out: 2 }, second] }))
  expect(session.doc).toBe(before)
  expect(session.error).toBeTruthy()
  await act(async () => session.setLinking(false))
  await act(async () => session.commit({ ...session.doc, clips: [{ ...first, out: 2 }, second] }))
  expect(session.doc.clips[1].start).toBe(2)
  expect(session.error).toBeNull()
})

it('places cards at main seams, free gaps and available overlay and audio rows', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  const original = session.doc.clips[0].id
  await act(async () => session.placeSource('local-video', { row: 'video', time: 1 }))
  expect(session.doc.clips[1]).toMatchObject({ id: original, start: 5 })
  await act(async () => session.placeSource('local-video', { time: 2 }))
  const overlay = session.doc.clips[2]
  expect(overlay).toMatchObject({ overlay: true, start: 2 })
  await act(async () => session.placeSource('local-video', { row: overlay.id, time: 3 }))
  expect(session.doc.clips[3].trackId).not.toBe(overlay.id)
  await act(async () => session.placeSource('local-video', { row: overlay.id, time: 7 }))
  expect(session.doc.clips[4]).toMatchObject({ trackId: overlay.id, start: 7 })
  await act(async () => session.placeSource('local-music', { row: 'video', time: 2 }))
  const audio = session.doc.clips[5]
  expect(audio).toMatchObject({ kind: 'audio', start: 2 })
  await act(async () => session.placeSource('local-music', { row: audio.id, time: 8 }))
  expect(session.doc.clips[6]).toMatchObject({ trackId: audio.id, start: 8 })
  await act(async () => session.undo())
  expect(session.doc.clips).toHaveLength(6)
  await act(async () => session.commit({ ...session.doc, freeMain: true }))
  await act(async () => session.placeSource('local-video', { row: 'video', time: 14 }))
  expect(session.doc.clips.at(-1)).toMatchObject({ start: 14, gapBefore: 4 })
  expect(session.time).toBe(14)
})

it('keeps a pending drop through connection, import failure and retry without auto-appending twice', async () => {
  await render({ sources: [sources[0]], autoImport: true })
  await act(async () => session.placeSource('local-music', { time: 2 }))
  services.loadSource.mockRejectedValueOnce(new Error('offline'))
  await render({ sources, autoImport: true })
  expect(session.canRetryImport).toBe(true)
  await act(async () => session.retryImport())
  expect(session.doc.clips.map((c) => c.start)).toEqual([0, 2])
  expect(services.loadSource).toHaveBeenCalledTimes(3)
})

it('pastes linked media onto separate rows when linkage was disabled after copying', async () => {
  await render()
  await act(async () => session.addSource('local-video'))
  await act(async () => session.addSource('local-music'))
  const [main, audio] = session.doc.clips
  await act(async () =>
    session.commit({
      ...session.doc,
      tracks: { [audio.id]: { muted: true }, grade: { hidden: true } },
      colorClips: [
        {
          id: 'color',
          trackId: 'grade',
          start: 0,
          duration: 2,
          colorAdjustment: { exposure: 0, contrast: 0, saturation: 0 },
        },
      ],
    }),
  )
  await act(async () => session.copyClip(main))
  await act(async () => session.setLinking(false))
  await act(async () => session.pasteClip(0))
  const soundCopy = session.doc.clips.at(-1)!
  const colorCopy = session.doc.colorClips!.at(-1)!
  expect(soundCopy.trackId).not.toBe(audio.id)
  expect(colorCopy.trackId).not.toBe('grade')
  expect(session.doc.tracks?.[soundCopy.trackId!]?.muted).toBe(true)
  expect(session.doc.tracks?.[colorCopy.trackId]?.hidden).toBe(true)
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))
