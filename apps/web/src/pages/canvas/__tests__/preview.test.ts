import { expect, it } from 'vitest'
import { canvasPreview } from '@/pages/canvas/editor/preview'
import type { SavedNode } from '@/types/canvas'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

const node: SavedNode = {
  id: 'node',
  name: '分镜',
  type: 'image',
  schemaVersion: 1,
  position: { x: 0, y: 0 },
  size: { width: 320, height: 240 },
  zIndex: 0,
  data: { text: '', prompt: '', assetId: 'unavailable-asset' },
}

it('does not reconstruct asset URLs from an unexpanded saved asset ID', () => {
  expect(canvasPreview([node])).toMatchObject({ images: [], empty: false })
  expect(canvasPreview([])).toMatchObject({ images: [], empty: true })
  expect(canvasPreview([{ ...node, type: 'group' }]).nodes).toEqual([{ id: 'node', name: '分镜' }])
})

it('limits image downloads, deduplicates reused assets, and retains the saved document', () => {
  const assets: ImageAsset[] = Array.from({ length: 4 }, (_, i) => ({
    id: `asset-${i}`,
    contentType: 'image/png',
    url: `/api/v1/image-assets/asset-${i}`,
    width: 1024,
    height: 1024,
    byteSize: 1024,
    createdAt: `2026-11-0${i + 1}T00:00:00Z`,
  }))
  const nodes = [
    ...assets.map((asset, i) => ({ ...node, id: `node-${i}`, result: asset })),
    { ...node, id: 'duplicate', result: assets[3], directorAssets: [assets[3]] },
  ]
  const saved = structuredClone(nodes)
  expect(canvasPreview(nodes).images.map((image) => image.id)).toEqual([
    'asset-3',
    'asset-2',
    'asset-1',
  ])
  expect(nodes).toEqual(saved)
})
