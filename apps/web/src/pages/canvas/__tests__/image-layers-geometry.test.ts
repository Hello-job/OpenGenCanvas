import { describe, expect, it } from 'vitest'
import { transformLayer } from '@/pages/canvas/editor/image/layers/geometry'
import { compositionFromTask } from '@/pages/canvas/editor/image/layers/document'
import { layersTask } from '@tests/fixtures/layers'

describe('layer pointer geometry', () => {
  it('keeps the opposite corner fixed after rotated and flipped resizing', () => {
    const doc = compositionFromTask(layersTask)!,
      layer = { ...doc.layers[1], rotation: 35, flipX: true }
    const next = { ...layer, ...transformLayer(layer, doc, 40, 25, 'tl') }
    const anchor = (l: typeof layer) => {
      const angle = (l.rotation * Math.PI) / 180,
        x = ((l.width * doc.width) / 2) * -1,
        y = (l.height * doc.height) / 2
      return [
        (l.x + l.width / 2) * doc.width + x * Math.cos(angle) - y * Math.sin(angle),
        (l.y + l.height / 2) * doc.height + x * Math.sin(angle) + y * Math.cos(angle),
      ]
    }
    expect(anchor(next)[0]).toBeCloseTo(anchor(layer)[0], 8)
    expect(anchor(next)[1]).toBeCloseTo(anchor(layer)[1], 8)
    expect(next.width).not.toBe(layer.width)
  })
  it('moves in canvas pixels and resizes the requested left corner with keyboard deltas', () => {
    const doc = compositionFromTask(layersTask)!,
      layer = doc.layers[1]
    expect(transformLayer(layer, doc, 10, 0).x).toBeCloseTo(layer.x + 10 / doc.width)
    const next = transformLayer(layer, doc, 10, 0, 'tl')
    expect(next.width).toBeCloseTo(layer.width - 10 / doc.width)
    expect(next.x).toBeCloseTo(layer.x + 10 / doc.width)
  })
})
