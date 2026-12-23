import { describe, expect, it } from 'vitest'
import {
  initialExpandFrame,
  moveExpandImage,
  resizeExpandFrame,
  validExpandFrame,
  expandAspect,
} from '@/pages/canvas/editor/image/expand/geometry'
describe('expansion geometry', () => {
  const source = { width: 960, height: 540 }
  it('starts with extra padding and constrains moving the original completely inside', () => {
    const frame = initialExpandFrame(source)
    expect(validExpandFrame(frame, source)).toBe(true)
    const moved = moveExpandImage(frame, source, 10000, -10000)
    expect(moved.x + source.width).toBe(frame.width)
    expect(moved.y).toBe(0)
  })
  it('resizes padding from each corner while retaining every source pixel', () => {
    const frame = initialExpandFrame(source)
    const next = resizeExpandFrame(frame, source, 'tl', -40, -30)
    expect(next).toEqual({
      ...frame,
      width: frame.width + 40,
      height: frame.height + 30,
      x: frame.x + 40,
      y: frame.y + 30,
    })
    expect(resizeExpandFrame(frame, source, 'br', 100000, 100000)).toBe(frame)
    expect(validExpandFrame(expandAspect(frame, source, 1), source)).toBe(true)
  })
})
