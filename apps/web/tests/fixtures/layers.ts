import type { ImageAsset, ImageTask } from '@opengencanvas/client/types/image-generation'
export const asset = (index: number): ImageAsset => ({
  id: `b8300000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  url: `/api/v1/image-assets/b8300000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  contentType: 'image/png',
  width: index === 1 ? 512 : 128,
  height: index === 1 ? 256 : 128,
  byteSize: 100,
  createdAt: '2026-10-30T00:00:00Z',
})
export const layersTask = {
  id: asset(9).id,
  status: 'succeeded',
  kind: 'image',
  imageOperation: { kind: 'layers', sourceAssetId: asset(8).id },
  result: asset(1),
  outputs: [1, 2, 3].map((i) => ({
    id: asset(i).id,
    index: i - 1,
    role: i === 1 ? 'base' : 'foreground',
    zIndex: i,
    name: `层 ${i}`,
    bounds: i === 1 ? undefined : [100 * i, 200, 100 * i + 200, 600],
    asset: asset(i),
  })),
} as ImageTask
