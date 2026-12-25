import { expect, it } from 'vitest'
import { placeTracks, reorderTrack, visualLayers } from '../utils/timeline-tracks'
import { insertMedia } from '../utils/media-placement'
import { createSubtitle } from '../utils/subtitles'
import { prepareClipMove } from '../utils/clip-drag'
import { insertTimelineTracks, moveTimelineClips } from '../utils/move-timeline-clips'
import { timelinePercent, timelineScale } from '../hooks/use-timeline-zoom'
import { normalizeEdit, timelineRows } from '../utils/timeline'
import { videoTracks } from '../utils/transition-seams'
import type { MediaClip, VideoEditDocument } from '../types'
const shot = (id: string, start: number): MediaClip => ({
  id,
  start,
  kind: 'video',
  source: {
    id,
    label: id,
    url: id,
    kind: 'video',
    duration: 2,
    width: 64,
    height: 48,
  },
  in: 0,
  out: 2,
  speed: 1,
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
})
const linked = {
  overlay: true,
  audio: true,
  text: true,
  subtitles: true,
  color: true,
}
it('reuses the magnetic slot and previews linked moves and collisions before committing', () => {
  const a = shot('a', 0)
  const doc: VideoEditDocument = {
    version: 1,
    clips: [a, shot('b', 2), { ...shot('x', 1), kind: 'audio', trackId: 'sound' }],
  }
  const move = prepareClipMove(doc, [a], linked)
  expect(move.reorder(2.9).next).toBe(doc)
  const after = move.reorder(3.1)
  expect(move.reorder(3.5)).toBe(after)
  expect(after.allowed).toBe(true)
  expect(after.starts.get('x')).toBe(3)
  const blocked: VideoEditDocument = {
    ...doc,
    clips: [...doc.clips, { ...shot('y', 4), kind: 'audio', trackId: 'sound' }],
  }
  expect(prepareClipMove(blocked, [a], linked).reorder(3.1).allowed).toBe(false)
})

it('moves a main shot to an existing overlay row without deleting the shot or its linked audio', () => {
  const doc: VideoEditDocument = {
    version: 1,
    clips: [
      shot('a', 0),
      shot('b', 2),
      { ...shot('p', 2), overlay: true },
      { ...shot('s', 0), kind: 'audio' },
    ],
  }
  const moved = moveTimelineClips(doc, ['a'], 0, 'p')
  const result = normalizeEdit(moved, { previous: doc, linked })
  expect(result.clips).toHaveLength(4)
  expect(result.clips[0]).toMatchObject({
    overlay: true,
    trackId: 'p',
    start: 0,
  })
  expect(result.clips[1].start).toBe(0)
  expect(moveTimelineClips(doc, ['a'], 1, 'p')).toBe(doc)
})
it('keeps group spacing when clamping at zero and avoids same-track collisions', () => {
  const doc: VideoEditDocument = {
    version: 1,
    clips: [
      shot('a', 0),
      { ...shot('s', 1), kind: 'audio' },
      { ...shot('p', 4), kind: 'audio', trackId: 's' },
      { ...shot('q', 8), kind: 'audio', trackId: 's' },
    ],
  }
  expect(moveTimelineClips(doc, ['s', 'p'], -4).clips.map((c) => c.start)).toEqual([0, 0, 3, 8])
  expect(moveTimelineClips(doc, ['s', 'p'], 3)).toBe(doc)
})
it('splits a group to a new audio track, preserving timing and track controls', () => {
  const audio = (id: string, start: number) =>
    ({ ...shot(id, start), kind: 'audio', trackId: 'audio' }) as const
  const doc: VideoEditDocument = {
    version: 1,
    clips: [shot('a', 0), audio('a1', 1), audio('a2', 4), audio('a3', 7)],
    tracks: { audio: { muted: true } },
  }
  const moved = insertTimelineTracks(doc, ['a1', 'a2'], 0, {
    before: 'end-of-audio',
  })
  const [first, second] = moved.clips.slice(-2)
  expect(first).toMatchObject({ id: 'a1', start: 1 })
  expect(second).toMatchObject({ id: 'a2', start: 4, trackId: first.trackId })
  expect(first.trackId).not.toBe('audio')
  expect(moved.tracks?.[first.trackId!]).toEqual({ muted: true })
  expect(moved.clips.find((clip) => clip.id === 'a3')).toBe(doc.clips[3])
  expect(insertTimelineTracks(doc, ['a', 'a1'], 0, { before: 'end-of-audio' })).toBe(doc)
})
it('maps an overlay track above another without changing its timing or cutting its transition', () => {
  const lower = { ...shot('P', 0), overlay: true, trackId: 'lower' }
  const second = {
    ...shot('Q', 2),
    overlay: true,
    trackId: 'lower',
    transition: { from: 'P', kind: 'dissolve' as const, duration: 1 },
  }
  const upper = { ...shot('R', 0), overlay: true, trackId: 'upper' }
  const doc: VideoEditDocument = {
    version: 1,
    clips: [shot('main', 0), lower, upper, second],
  }
  const next = insertTimelineTracks(doc, ['P', 'Q'], 0, {
    before: 'upper',
    beforeTrack: 'upper',
  })
  expect(timelineRows(doc).map((row) => row.id)).toEqual(['upper', 'lower', 'video'])
  expect(timelineRows(next).map((row) => row.id)).toEqual(['lower', 'upper', 'video'])
  expect(videoTracks(normalizeEdit(next).clips).map((row) => row.map((clip) => clip.id))).toEqual([
    ['main'],
    ['R'],
    ['P', 'Q'],
  ])
  expect(normalizeEdit(next).clips.at(-1)).toEqual(second)
})
it('maps a ten-second viewport to 40 percent and doubles zoom every ten points', () => {
  expect(timelineScale(1200, 40)).toBe(120)
  expect(timelineScale(1200, 50)).toBe(240)
  expect(timelinePercent(1200, 240)).toBe(50)
  expect(timelineScale(1200, 180)).toBe(timelineScale(1200, 100))
})

it('can lift the entire main track without reusing its reserved id, then dock it again', () => {
  const doc: VideoEditDocument = {
    version: 1,
    clips: [shot('video', 0)],
    tracks: { video: { muted: true } },
  }
  const lifted = insertTimelineTracks(doc, ['video'], 0, { before: 'video' })
  const [layer, main] = timelineRows(lifted)
  expect(layer.id).not.toBe('video')
  expect(layer.clips[0]).toMatchObject({ overlay: true, start: 0 })
  expect(main.clips).toEqual([])
  expect(lifted.tracks?.[layer.id]?.muted).toBe(true)
  const docked = normalizeEdit(moveTimelineClips(lifted, ['video'], 0, 'video'))
  expect(timelineRows(docked).map((row) => row.id)).toEqual(['video'])
  expect(docked.clips[0]).toMatchObject({ overlay: false, start: 0 })
})

it('keeps the requested visual insertion between a title and a grade after serialization', () => {
  const doc: VideoEditDocument = {
    version: 1,
    clips: [
      shot('a', 0),
      {
        id: 'title',
        kind: 'text',
        text: 'Hello',
        start: 0,
        duration: 2,
        fontSize: 32,
        color: '#fff',
        x: 0.5,
        y: 0.5,
      },
    ],
    colorClips: [
      {
        id: 'c',
        trackId: 'grade',
        start: 0,
        duration: 2,
        colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
      },
    ],
  }
  const next = insertTimelineTracks(doc, ['a'], 0, { before: 'grade' })
  const rows = timelineRows(JSON.parse(JSON.stringify(next)))
  expect(rows.map((row) => row.kind)).toEqual(['text', 'video', 'color', 'video'])
  expect(rows[1].clips[0].id).toBe('a')
})

it.each(['audio', 'video'] as const)(
  'reuses a free %s row on an occupied drop but honors an explicit gap',
  (kind) => {
    const layer = (id: string, start: number) => ({
      ...shot(id, start),
      kind,
      overlay: kind === 'video',
      trackId: id,
    })
    const doc: VideoEditDocument = {
      version: 1,
      clips: [shot('main', 0), layer('a', 0), layer('b', 6)],
    }
    const added = { ...shot('new', 0), kind }
    const drop = { time: 1, row: 'a', before: 'b' }
    expect(insertMedia(doc, added, drop).clips.at(-1)).toMatchObject({
      trackId: 'b',
      start: 1,
    })
    const gap = insertMedia(doc, added, { time: 1, before: 'b' })
    const rows = timelineRows(gap).map((r) => r.id)
    expect(rows[rows.indexOf('b') - 1]).toBe('new')
  },
)

it('keeps legacy caption stacking when only audio tracks are reordered', () => {
  const a = { ...createSubtitle('a', 'A', 0, 2), trackId: 'a' }
  const b = { ...createSubtitle('b', 'B', 0, 2), trackId: 'b' }
  const doc: VideoEditDocument = {
    version: 1,
    clips: [a, b, { ...shot('music', 0), kind: 'audio' }, { ...shot('voice', 0), kind: 'audio' }],
  }
  const next = normalizeEdit(reorderTrack(doc, 'voice', 'music'))
  expect(
    timelineRows(next)
      .slice(-2)
      .map((row) => row.id),
  ).toEqual(['voice', 'music'])
  expect(visualLayers(next)).toEqual([{ kind: 'text', clips: [a, b] }])
  const inserted = normalizeEdit(insertTimelineTracks(doc, ['voice'], 0, { before: 'music' }))
  expect(visualLayers(inserted)).toEqual([{ kind: 'text', clips: [a, b] }])
})

it('uses the requested layer when a title is dropped in the gap just above the main track', () => {
  const a = { ...createSubtitle('a', 'A', 0, 2), trackId: 'a' }
  const b = { ...createSubtitle('b', 'B', 0, 2), trackId: 'b' }
  const next = placeTracks({ version: 1, clips: [a, b] }, ['b'], 'video')
  expect(visualLayers(next)).toEqual([{ kind: 'text', clips: [b, a] }])
})

it('reorders audio rows independently, and uses the old layer order for documents without an explicit order', () => {
  const audio = (id: string) => ({ ...shot(id, 0), kind: 'audio' as const })
  const doc: VideoEditDocument = {
    version: 1,
    clips: [audio('voice'), shot('base', 0), audio('music'), { ...shot('pip', 0), overlay: true }],
  }
  const next = reorderTrack(doc, 'music', 'voice')
  expect(timelineRows(next).map((row) => row.id)).toEqual(['pip', 'video', 'music', 'voice'])
  expect(reorderTrack(next, 'music', 'pip')).toBe(next)
  expect(next.clips).toBe(doc.clips)
})
