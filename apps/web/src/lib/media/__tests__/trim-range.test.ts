import { describe, expect, it } from 'vitest'
import { adjustMediaTrimRange } from '@/lib/media/trim-range'

describe('trim selection constraints', () => {
  it('clamps handles without allowing an empty selection', () => {
    expect(adjustMediaTrimRange([1, 3], 'start', 9, 5, false)).toEqual([2.9, 3])
    expect(adjustMediaTrimRange([1, 3], 'end', -9, 5, false)).toEqual([1, 1.1])
    expect(adjustMediaTrimRange([0, 0.05], 'start', 5, 0.05, true)).toEqual([0, 0.05])
  })
  it('limits retake duration without moving the opposite handle', () => {
    const limits = { min: 4, max: 10 }
    expect(adjustMediaTrimRange([3, 8], 'start', 9, 20, false, limits)).toEqual([4, 8])
    expect(adjustMediaTrimRange([3, 8], 'end', 20, 20, false, limits)).toEqual([3, 13])
    expect(adjustMediaTrimRange([13, 17], 'start', -20, 20, false, limits)).toEqual([7, 17])
    expect(adjustMediaTrimRange([3, 8], 'move', 20, 20, false, limits)).toEqual([15, 20])
  })
  it('preserves length on drag and supports optional whole-second snapping', () => {
    expect(adjustMediaTrimRange([1, 3], 'move', 9, 5, false)).toEqual([3, 5])
    expect(adjustMediaTrimRange([1.2, 3.2], 'move', 0.4, 5, true)).toEqual([2, 4])
    expect(adjustMediaTrimRange([1, 3], 'start', 0.35, 5, false)).toEqual([1.35, 3])
  })
})
