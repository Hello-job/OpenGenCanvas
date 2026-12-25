import { expect, it, vi } from 'vitest'
import { clipHidden } from '../utils/timeline'
import { drawEditText } from '../rendering/draw-text'
import { applyTextStyle, createSubtitle, updateEditClip } from '../utils/subtitles'
import { textOverlayFrames } from '../utils/text-overlay-frames'
import { moveTextTrack, nextTextSlot, textTracks } from '../utils/text-tracks'
import type { TextClip, VideoEditDocument } from '../types'

const title: TextClip = {
  id: 'title',
  kind: 'text',
  text: 'Title',
  start: 0.25,
  duration: 2,
  fontSize: 48,
  color: '#ffffff',
  x: 0.5,
  y: 0.5,
}
const cue = createSubtitle('cue', 'First', 0, 1)
const other = {
  ...cue,
  id: 'other',
  trackId: 'other',
  text: 'Second',
  start: 1,
}
const doc: VideoEditDocument = { version: 1, clips: [title, cue, other] }

it('preserves animation and opacity across saves and copies styles without overwriting timing, text or track identity', () => {
  const next = updateEditClip(doc, {
    ...cue,
    animation: { loop: { kind: 'wave', duration: 1 } },
    strokeOpacity: 35,
    textScale: 125,
  })
  expect(next.clips[2]).toBe(other)
  const restored = JSON.parse(
    JSON.stringify(
      applyTextStyle(next, {
        ...cue,
        animation: { loop: { kind: 'wave', duration: 1 } },
        strokeOpacity: 35,
        textScale: 125,
      }),
    ),
  )
  expect(restored.clips[2]).toEqual({
    ...other,
    animation: { loop: { kind: 'wave', duration: 1 } },
    strokeOpacity: 35,
    textScale: 125,
  })
  expect(restored.clips[0]).toEqual(title)
})
it('keeps static intervals compact and samples animations on project frames even when the title starts between frames', () => {
  const intro = textOverlayFrames(
    [{ ...title, animation: { enter: { kind: 'fadeIn', duration: 0.6 } } }],
    3,
  )
  expect(intro.slice(0, 3).map((frame) => frame.time)).toEqual([0, 0.25, 8 / 30])
  expect(intro.at(-3)?.time).toBe(26 / 30)
  expect(intro.at(-2)?.clips).toEqual([])
  const outro = textOverlayFrames(
    [{ ...title, animation: { exit: { kind: 'fadeOut', duration: 0.6 } } }],
    3,
  )
  expect(outro[2].time).toBe(50 / 30)
  const loop = textOverlayFrames(
    [{ ...title, animation: { loop: { kind: 'pulse', duration: 1 } } }],
    3,
  )
  expect(loop.filter((frame) => frame.clips.length)).toHaveLength(61)
})
it('multiplies animated opacity into the background, outline and fill independently', () => {
  const calls: number[] = []
  const stack: number[] = []
  const context = {
    globalAlpha: 1,
    save() {
      stack.push(this.globalAlpha)
    },
    restore() {
      this.globalAlpha = stack.pop()!
    },
    measureText: () => ({ width: 50 }),
    fillRect() {
      calls.push(this.globalAlpha)
    },
    strokeText() {
      calls.push(this.globalAlpha)
    },
    fillText() {
      calls.push(this.globalAlpha)
    },
  }
  drawEditText(
    context as unknown as CanvasRenderingContext2D,
    {
      ...title,
      animation: { enter: { kind: 'fadeIn', duration: 0.6 } },
      strokeWidth: 3,
      strokeOpacity: 40,
      backgroundOpacity: 60,
    },
    1920,
    1080,
    title.start + 0.3,
  )
  expect(calls).toHaveLength(3)
  ;[0.3, 0.2, 0.5].forEach((alpha, index) => expect(calls[index]).toBeCloseTo(alpha))
  expect(context.globalAlpha).toBe(1)
})
it('animates whole graphemes for a wave', () => {
  const fillText = vi.fn<CanvasRenderingContext2D['fillText']>()
  const context = {
    save: vi.fn<CanvasRenderingContext2D['save']>(),
    restore: vi.fn<CanvasRenderingContext2D['restore']>(),
    measureText: (value: string) => ({ width: value.length * 24 }),
    fillText,
  }
  drawEditText(
    context as unknown as CanvasRenderingContext2D,
    {
      ...title,
      text: '字👩‍💻',
      animation: { loop: { kind: 'wave', duration: 1 } },
    },
    1920,
    1080,
  )
  expect(fillText.mock.calls.map(([text]) => text)).toEqual(['字', '👩‍💻'])
  expect(fillText.mock.calls[0][2]).not.toBe(fillText.mock.calls[1][2])
})
it('moves a whole text track and finds free time without merging subtitles', () => {
  const second = { ...title, id: 'second', start: 3, trackId: title.id }
  const third = { ...title, id: 'third' }
  const next = moveTextTrack({ ...doc, clips: [title, cue, third, second] }, title.id, third.id)
  expect(textTracks(next).map((track) => track.clips)).toEqual([[third], [title, second]])
  expect(next.clips[1]).toBe(cue)
  expect(nextTextSlot([title, second], 1, 6)).toEqual({
    start: 2.25,
    end: 3,
    available: true,
  })
  expect(nextTextSlot([title, second], 4, 5)).toMatchObject({
    available: false,
  })
})

it('keeps individual cue visibility independent from shared styling and track visibility', () => {
  const hidden = { ...cue, hidden: true }
  const next = updateEditClip({ ...doc, clips: [cue, { ...other, trackId: undefined }] }, hidden)
  expect(clipHidden(next, next.clips[0])).toBe(true)
  expect(clipHidden(next, next.clips[1])).toBe(false)
  expect(clipHidden({ ...next, tracks: { subtitles: { hidden: true } } }, next.clips[1])).toBe(true)
})

it('samples looping text at the chosen frame rate', () => {
  const frames = textOverlayFrames(
    [
      {
        ...title,
        start: 0,
        duration: 1,
        animation: { loop: { kind: 'wave', duration: 1 } },
      },
    ],
    1,
    24,
  )
  expect(frames).toHaveLength(25)
  expect(frames[1].time).toBe(1 / 24)
})

it('applies title styles only to the selected text track', () => {
  const sibling = {
    ...title,
    id: 'sibling',
    trackId: title.id,
    start: 4,
    text: 'Second title',
  }
  const independent = { ...sibling, id: 'independent', trackId: undefined }
  const styled = {
    ...title,
    color: '#ffff33',
    x: 0.25,
    maxWidth: 62,
    textScale: 130,
  }
  const next = applyTextStyle({ version: 1, clips: [styled, sibling, independent, cue] }, styled)
  expect(next.clips[1]).toMatchObject({
    ...sibling,
    color: styled.color,
    x: 0.25,
    maxWidth: 62,
    textScale: 130,
  })
  expect(next.clips[2]).toBe(independent)
  expect(next.clips[3]).toBe(cue)
})

it('combines entrance, exit and a separately timed looping scale on the same frame', () => {
  const scale = vi.fn<CanvasRenderingContext2D['scale']>()
  const alpha: number[] = []
  const ctx = {
    globalAlpha: 1,
    save: vi.fn<CanvasRenderingContext2D['save']>(),
    restore: vi.fn<CanvasRenderingContext2D['restore']>(),
    translate: vi.fn<CanvasRenderingContext2D['translate']>(),
    scale,
    measureText: () => ({ width: 60 }),
    fillText() {
      alpha.push(this.globalAlpha)
    },
  }
  const clip: TextClip = {
    ...title,
    start: 0,
    duration: 1,
    animation: {
      enter: { kind: 'fadeIn', duration: 1 },
      exit: { kind: 'fadeOut', duration: 1 },
      loop: { kind: 'pulse', duration: 2 },
    },
  }
  drawEditText(ctx as unknown as CanvasRenderingContext2D, clip, 1920, 1080, 0.5)
  expect(alpha).toEqual([0.25])
  expect(scale).toHaveBeenCalledWith(1.07, 1.07)
  expect(textOverlayFrames([clip], 1, 60)).toHaveLength(61)
})

it('skips static middle frames between independently timed entrance and exit effects', () => {
  const clip: TextClip = {
    ...title,
    start: 0,
    duration: 4,
    animation: {
      enter: { kind: 'zoomIn', duration: 0.3 },
      exit: { kind: 'slideDown', duration: 0.5 },
    },
  }
  const frames = textOverlayFrames([clip], 4, 30)
  expect(frames.find((frame) => frame.time === 0.3)?.duration).toBeCloseTo(3.2)
  expect(frames.find((frame) => frame.time === 3.5)?.duration).toBeCloseTo(1 / 30)
})

it('applies alpha to the normal fill, highlighted background and highlighted fill separately', () => {
  const alpha: number[] = []
  const stack: number[] = []
  const ctx = {
    globalAlpha: 1,
    save() {
      stack.push(this.globalAlpha)
    },
    restore() {
      this.globalAlpha = stack.pop()!
    },
    measureText: (text: string) => ({ width: text.length * 24 }),
    fillRect() {
      alpha.push(this.globalAlpha)
    },
    fillText() {
      alpha.push(this.globalAlpha)
    },
    beginPath: vi.fn<CanvasRenderingContext2D['beginPath']>(),
    rect: vi.fn<CanvasRenderingContext2D['rect']>(),
    clip: vi.fn<CanvasRenderingContext2D['clip']>(),
  }
  drawEditText(
    ctx as unknown as CanvasRenderingContext2D,
    {
      ...title,
      wordHighlight: true,
      textOpacity: 25,
      highlightOpacity: 65,
      highlightBackgroundOpacity: 35,
    },
    1920,
    1080,
  )
  expect(alpha).toEqual([0.25, 0.35, 0.65])
  expect(ctx.globalAlpha).toBe(1)
})

it('wraps at the displayed default width and scales line width with the text', () => {
  const fillText = vi.fn<CanvasRenderingContext2D['fillText']>()
  const ctx = {
    globalAlpha: 1,
    save: vi.fn<CanvasRenderingContext2D['save']>(),
    restore: vi.fn<CanvasRenderingContext2D['restore']>(),
    measureText: (value: string) => ({ width: value.length * 20 }),
    fillText,
  }
  drawEditText(
    ctx as unknown as CanvasRenderingContext2D,
    { ...title, text: 'ABCDEFGHI' },
    100,
    1080,
  )
  expect(fillText.mock.calls.map((call) => call[0])).toEqual(['ABCD', 'EFGH', 'I'])
  fillText.mockClear()
  drawEditText(
    ctx as unknown as CanvasRenderingContext2D,
    { ...title, text: 'ABCDEFGHI', textScale: 200 },
    100,
    1080,
  )
  expect(fillText.mock.calls.map((call) => call[0])).toEqual(['ABCDEFGHI'])
})

it('limits the expanded subtitle style action to the current row', () => {
  const sibling = { ...cue, id: 'same-row', text: 'Keep', start: 3 }
  const result = applyTextStyle(
    { ...doc, clips: [cue, sibling, other] },
    { ...cue, presetId: 'period', textOpacity: 65 },
    true,
  )
  expect(result.clips[1]).toMatchObject({
    text: 'Keep',
    start: 3,
    presetId: 'period',
    textOpacity: 65,
  })
  expect(result.clips[2]).toBe(other)
})
