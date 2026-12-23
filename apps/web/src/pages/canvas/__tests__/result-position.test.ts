import { expect, it } from 'vitest'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
const node = (id: string, x: number, y: number): CanvasNode => ({
  id,
  type: 'image',
  schemaVersion: 1,
  name: id,
  position: { x, y },
  size: { width: 480, height: 270 },
  data: { text: '', prompt: '' },
})
it('places the result to the right, then chooses a nearby free vertical space when occupied', () => {
  const source = node('source', 0, 0),
    result = node('result', 0, 0),
    occupied = node('existing', 608, 0)
  expect(imageResultPosition(source, result, [source], [])).toEqual({ x: 608, y: 0 })
  expect(imageResultPosition(source, result, [source, occupied], [])).toEqual({ x: 608, y: 366 })
  expect(occupied.position).toEqual({ x: 608, y: 0 })
})
