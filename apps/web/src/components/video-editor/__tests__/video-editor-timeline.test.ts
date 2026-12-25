import { describe, expect, it } from 'vitest'
import {
  audioGain,
  trimClip,
  trimToPlayhead,
  timelineRows,
  clipHidden,
  clipMuted,
  snapTime,
  clipDuration,
  editDuration,
  previewDuration,
  moveVideo,
  maxTransitionDuration,
  normalizeEdit,
  outputSize,
  splitClip,
} from '@/components/video-editor/utils/timeline'
import { changeTransitions, transitionSeams } from '../utils/transition-seams'
import { readEditTransitions } from '../utils/read-edit-transitions'
import type { MediaClip, VideoEditDocument } from '@/components/video-editor/types'

const clip: MediaClip = {
  id: 'v1',
  kind: 'video',
  source: {
    id: 'source',
    url: 'https://example.test/a.mp4',
    kind: 'video',
    label: 'Video',
    duration: 12,
    width: 1920,
    height: 1080,
  },
  start: 0,
  in: 2,
  out: 10,
  speed: 2,
  volume: 0.8,
  muted: false,
  fadeIn: 1,
  fadeOut: 1,
}
const doc: VideoEditDocument = {
  version: 1,
  clips: [clip, { ...clip, id: 'v2', start: 4, speed: 1 }],
}
describe('video edit timeline', () => {
  it('splits speed-adjusted source ranges without changing output duration', () => {
    const next = splitClip(doc, 'v1', 1.5, 'split')
    expect(next.clips[0]).toMatchObject({
      in: 2,
      out: 5,
      start: 0,
      fadeOut: 1,
      fadeRange: { in: 2, out: 10, speed: 2 },
    })
    expect(next.clips[1]).toMatchObject({
      in: 5,
      out: 10,
      start: 1.5,
      fadeIn: 1,
      fadeRange: { in: 2, out: 10, speed: 2 },
    })
    expect(next.clips[2].start).toBe(4)
    expect(editDuration(next)).toBe(editDuration(doc))
  })
  it('rejects splits outside the clip and at its boundaries', () => {
    expect(splitClip(doc, 'v1', -1, 'x')).toBe(doc)
    expect(splitClip(doc, 'v1', 4, 'x')).toBe(doc)
    expect(splitClip(doc, 'v1', 0.01, 'x')).toBe(doc)
  })
  it('reorders main video while preserving audio positions', () => {
    const audio = { ...clip, id: 'a', kind: 'audio' as const, start: 2 }
    const next = moveVideo({ ...doc, clips: [...doc.clips, audio] }, 'v2', -1)
    expect(next.clips.map((c) => [c.id, c.start])).toEqual([
      ['v2', 0],
      ['v1', 8],
      ['a', 2],
    ])
  })
  it('closes video gaps after trimming/deleting and keeps overlays independent', () => {
    expect(normalizeEdit({ ...doc, clips: [doc.clips[1]] }).clips[0].start).toBe(0)
    expect(clipDuration(clip)).toBe(4)
    const extended: VideoEditDocument = {
      ...doc,
      clips: [
        ...doc.clips,
        {
          id: 'text',
          kind: 'text',
          text: '字幕',
          start: 50,
          duration: 30,
          fontSize: 48,
          color: '#ffffff',
          x: 0.5,
          y: 0.8,
        },
      ],
    }
    expect(editDuration(extended)).toBe(12)
    expect(previewDuration(extended)).toBe(80)
  })
  it('applies fade envelopes and mute', () => {
    expect(audioGain(clip, 0.5)).toBeCloseTo(0.4)
    expect(audioGain(clip, 3.5)).toBeCloseTo(0.4)
    expect(audioGain({ ...clip, muted: true }, 2)).toBe(0)
    expect(audioGain(clip, 5)).toBe(0)
  })
  it('preserves source aspect, even dimensions and caps exports at 1080p', () => {
    expect(outputSize(3840, 2160)).toEqual({ width: 1920, height: 1080 })
    expect(outputSize(1080, 1920)).toEqual({ width: 606, height: 1080 })
    expect(outputSize(641, 361)).toEqual({ width: 640, height: 360 })
  })
})

describe('timeline gestures and track state', () => {
  it('converts trim gestures through speed, clamps source bounds and ripples video', () => {
    expect(trimClip(clip, 'in', 1)).toMatchObject({ in: 4, start: 0 })
    expect(trimClip(clip, 'out', 100)).toMatchObject({ out: 12 })
    expect(clipDuration(trimClip(clip, 'in', 100))).toBeCloseTo(0.1)
    const next = trimToPlayhead(doc, 'v1', 1.5, 'out')
    expect(next.clips[0]).toMatchObject({ out: 5 })
    expect(next.clips[1].start).toBe(1.5)
  })
  it('trims audio while keeping its ending position and split segments in one row', () => {
    const audio = { ...clip, id: 'audio', kind: 'audio' as const, start: 3 }
    const trimmed = trimClip(audio, 'in', 1)
    expect(trimmed.start + clipDuration(trimmed)).toBe(7)
    const next = splitClip({ version: 1, clips: [audio] }, 'audio', 5, 'a2')
    expect(timelineRows(next).find((r) => r.kind === 'audio')?.clips).toHaveLength(2)
    const hidden = { ...next, tracks: { audio: { hidden: true } } }
    expect(hidden.clips.every((c) => clipHidden(hidden, c) && clipMuted(hidden, c))).toBe(true)
  })
  it('keeps hidden main-track sound independent of visibility and snaps to nearest edge', () => {
    const hidden = { ...doc, tracks: { video: { hidden: true } } }
    expect(clipHidden(hidden, clip)).toBe(true)
    expect(clipMuted(hidden, clip)).toBe(false)
    expect(snapTime(2.04, [0, 2, 2.1], 0.08)).toBe(2)
    expect(snapTime(2.5, [0, 2], 0.08)).toBe(2.5)
  })
})

it('preserves portrait proportions and avoids upscaling at a chosen resolution', () => {
  expect(outputSize(1080, 1920, 720)).toEqual({ width: 404, height: 720 })
  expect(outputSize(640, 360, 720)).toEqual({ width: 640, height: 360 })
})

it.each([
  { fadeIn: 4, fadeOut: 0, at: 2 },
  { fadeIn: 0, fadeOut: 4, at: 8 },
  { fadeIn: 8, fadeOut: 8, at: 5 },
])('preserves the audible envelope across a cut: %j', ({ at, ...fades }) => {
  const original: MediaClip = {
    ...clip,
    kind: 'audio',
    in: 2,
    out: 12,
    start: 1,
    speed: 1,
    ...fades,
  }
  const split = splitClip({ version: 1, clips: [original] }, original.id, at + 1, 'right')
  const restored: VideoEditDocument = JSON.parse(JSON.stringify(split))
  for (let time = 1; time < 11; time += 0.05) {
    const actual = restored.clips.reduce(
      (gain, item) => gain + (item.kind === 'text' ? 0 : audioGain(item, time)),
      0,
    )
    expect(actual).toBeCloseTo(audioGain(original, time), 8)
  }
  const repeated = splitClip(restored, 'right', at + 1.5, 'third')
  for (let time = at + 1; time < 11; time += 0.05) {
    expect(
      repeated.clips.reduce(
        (gain, item) => gain + (item.kind === 'text' ? 0 : audioGain(item, time)),
        0,
      ),
    ).toBeCloseTo(audioGain(original, time), 8)
  }
})

it('keeps transitions attached to adjacent shots across splitting, trimming and reordering', () => {
  const pair = normalizeEdit({
    ...doc,
    clips: [
      clip,
      {
        ...clip,
        id: 'v2',
        transition: { from: clip.id, kind: 'white', duration: 1 },
      },
    ],
  })
  expect(pair.clips[1].start).toBe(4)
  expect(editDuration(pair)).toBe(8)
  const split = splitClip(pair, clip.id, 2, 'cut')
  expect(split.clips[2]).toMatchObject({
    transition: { from: 'cut', duration: 1 },
  })
  const shorter = normalizeEdit({
    ...pair,
    clips: [{ ...clip, out: 3 }, pair.clips[1]],
  })
  expect(shorter.clips[1]).toMatchObject({
    start: 0.5,
    transition: { duration: 1 },
  })
  const moved = moveVideo(pair, 'v2', -1)
  expect(moved.clips[0]).not.toHaveProperty('transition')
  expect(editDuration(moved)).toBe(8)
})

it('centers a transition at the cut without rippling later clips, overlays or gaps', () => {
  const overlay = { ...clip, id: 'overlay', overlay: true, start: 4.25 }
  const initial = normalizeEdit({
    version: 1,
    freeMain: true,
    clips: [...doc.clips, overlay, { ...clip, id: 'last', start: 15 }],
  })
  const seams = transitionSeams(initial.clips)
  expect(seams.map((seam) => seam.time)).toEqual([4])
  const added = changeTransitions(initial.clips, seams, {
    kind: 'white',
    duration: 2,
    from: clip.id,
  })
  expect(added.map((item) => item.start)).toEqual([0, 4, 4.25, 15])
  expect(editDuration({ ...initial, clips: added })).toBe(19)
  expect(transitionSeams(added)[0].time).toBe(4)
  expect(added[2]).toBe(overlay)
  expect(changeTransitions(added, seams)).toEqual(initial.clips)
  const separated = normalizeEdit({
    ...initial,
    clips: [added[0], { ...added[1], start: 5 }],
  })
  expect(separated.clips[1]).not.toHaveProperty('transition')
  expect(transitionSeams(separated.clips)).toEqual([])
})

it('scales colliding half-windows proportionally and restores the requested duration when a neighbor is removed', () => {
  const short = { ...clip, id: 'short', out: 4 }
  const initial = normalizeEdit({ ...doc, clips: [clip, short, doc.clips[1]] })
  expect(maxTransitionDuration(short, clip)).toBe(2)
  expect(maxTransitionDuration(doc.clips[1], doc.clips[1])).toBe(10)
  const seams = transitionSeams(initial.clips)
  const first = changeTransitions(initial.clips, [seams[0]], {
    kind: 'white',
    duration: 2,
    from: clip.id,
  })
  const both = changeTransitions(first, [seams[1]], {
    kind: 'black',
    duration: 1,
    from: short.id,
  })
  expect(both[1]).toMatchObject({ start: 4, transition: { duration: 4 / 3 } })
  expect(both[2]).toMatchObject({ start: 5, transition: { duration: 2 / 3 } })
  const saved = JSON.parse(JSON.stringify({ ...initial, clips: both }))
  expect(normalizeEdit(saved).clips).toEqual(both)
  expect(changeTransitions(saved.clips, [seams[1]])).toEqual(first)
})

it('limits requests to the available frames and accepts only touching cuts', () => {
  const seams = transitionSeams(doc.clips)
  const change = (duration: number) =>
    changeTransitions(doc.clips, seams, {
      from: clip.id,
      kind: 'dissolve',
      duration,
    })
  expect(change(0.01)[1]).toMatchObject({ transition: { duration: 0.1 } })
  expect(change(20)[1]).toMatchObject({ transition: { duration: 8 } })
  expect(transitionSeams([clip, { ...doc.clips[1], start: 4 + 1e-8 }])).toHaveLength(1)
  expect(transitionSeams([clip, { ...doc.clips[1], start: 4.01 }])).toHaveLength(0)
})

it('groups cuts by visual track and time, including split overlays, without crossing rows', () => {
  const overlay: MediaClip = { ...clip, id: 'pip', overlay: true, start: 2 }
  const separate: MediaClip = { ...overlay, id: 'solo', start: 6 }
  const split = splitClip(
    { ...doc, clips: [...doc.clips, overlay, separate] },
    overlay.id,
    4,
    'tail',
  )
  const reversed = [split.clips[3], split.clips[0], separate, split.clips[1], split.clips[2]]
  const seams = transitionSeams(reversed)
  expect(seams.map(({ left, right, time }) => [left.id, right.id, time])).toEqual([
    ['v1', 'v2', 4],
    ['pip', 'tail', 4],
  ])
  const added = changeTransitions(reversed, seams, {
    from: clip.id,
    kind: 'black',
    duration: 2,
  })
  expect(added[0]).toMatchObject({ transition: { from: 'pip', duration: 2 } })
  expect(added[3]).toMatchObject({ transition: { from: 'v1', duration: 2 } })
  const cleared = changeTransitions(added, [seams[1]])
  expect(cleared[0]).not.toHaveProperty('transition')
  expect(cleared[3]).toEqual(added[3])
  const splitAgain = splitClip({ ...doc, clips: added }, 'pip', 3.5, 'mid')
  expect(splitAgain.clips[0]).toMatchObject({
    transition: { from: 'mid', duration: 1 },
  })
  const moved = {
    ...doc,
    clips: added.map((item) => (item.id === 'tail' ? { ...item, trackId: 'other' } : item)),
  }
  expect(normalizeEdit(moved).clips[0]).not.toHaveProperty('transition')
  expect(readEditTransitions(moved).clips[0]).not.toHaveProperty('transition')
  const saved = { ...doc, clips: added }
  expect(readEditTransitions(saved)).toBe(saved)
})

it('drops an overlay transition when linked main-track edits separate its endpoints', () => {
  const pip = { ...clip, id: 'pip', overlay: true, start: 1, out: 8 }
  const tail = {
    ...pip,
    id: 'tail',
    start: 4,
    trackId: 'pip',
    transition: { from: 'pip', kind: 'white' as const, duration: 1 },
  }
  const before = { ...doc, clips: [...doc.clips, pip, tail] }
  const resized = normalizeEdit({
    ...before,
    clips: [{ ...clip, out: 12 }, ...before.clips.slice(1)],
  })
  const linked = normalizeEdit(resized, {
    previous: before,
    linked: {
      overlay: true,
      audio: true,
      text: true,
      subtitles: true,
      color: true,
    },
  })
  expect(linked.clips[3].start).toBe(5)
  expect(linked.clips[3]).not.toHaveProperty('transition')
})

it('migrates old overlaps at their midpoints only once, retaining source handles, fades, audio alignment and total duration', () => {
  const audio: MediaClip = { ...clip, kind: 'audio', id: 'audio', start: 3.25 }
  const old: VideoEditDocument = {
    version: 1,
    clips: [
      clip,
      audio,
      {
        ...clip,
        id: 'middle',
        start: 3,
        speed: 1,
        transition: { from: clip.id, kind: 'white', duration: 1 },
      },
      {
        ...clip,
        id: 'last',
        start: 10.5,
        transition: { from: 'middle', kind: 'black', duration: 0.5 },
      },
    ],
  }
  const before = JSON.stringify(old)
  const migrated = readEditTransitions(old)
  expect(JSON.stringify(old)).toBe(before)
  expect(editDuration(migrated)).toBe(editDuration(old))
  expect(migrated.clips[0]).toMatchObject({
    out: 9,
    fadeRange: { in: 2, out: 10, speed: 2 },
  })
  expect(migrated.clips[1]).toBe(audio)
  expect(migrated.clips[2]).toMatchObject({
    start: 3.5,
    in: 2.5,
    out: 9.75,
    fadeRange: { in: 2, out: 10, speed: 1 },
    transition: { duration: 1 },
  })
  expect(migrated.clips[3]).toMatchObject({ start: 10.75, in: 2.5 })
  expect(normalizeEdit(migrated)).toEqual(migrated)
  expect(readEditTransitions(migrated)).toBe(migrated)
  expect(readEditTransitions(doc)).toBe(doc)
})

it('preserves gaps only in free placement and excludes picture-in-picture from main duration', () => {
  const overlay = { ...clip, id: 'layer', overlay: true, start: 8 }
  const free = normalizeEdit({
    ...doc,
    freeMain: true,
    clips: [clip, overlay, { ...clip, id: 'next', start: 6 }],
  })
  expect(free.clips[2]).toMatchObject({ start: 6, gapBefore: 2 })
  expect(editDuration(free)).toBe(10)
  expect(timelineRows(free).map((row) => row.id)).toEqual(['layer', 'video'])
  const snapped = normalizeEdit({ ...free, freeMain: false })
  expect(snapped.clips[2].start).toBe(4)
  expect(editDuration(snapped)).toBe(8)
  expect(trimClip(overlay, 'in', 1).start).toBe(9)
})
