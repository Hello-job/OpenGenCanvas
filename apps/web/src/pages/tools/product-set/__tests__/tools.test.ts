import { expect, it } from 'vitest'
import {
  productTools,
  closestProductRatio,
  productToolDefaults,
  productSelectionFromTask,
  validProductSelection,
} from '@opengencanvas/client/lib/product-set/tools'
import { detailPageLayout } from '@/lib/product-set/detail-export'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import type { ImageToolTask } from '@opengencanvas/client/types/image-tool'

it('restores each tool recipe without batch-only metadata or loss of reference role', () => {
  for (const tool of productTools) {
    const selection = productToolDefaults(tool.id)
    if (tool.id === 'hot-seller-replicate') selection.referenceAssetId = 'style-asset'
    expect(validProductSelection(selection)).toBe(true)
    const task: ImageToolTask = {
      ...imageToolReuse.task,
      productSet: {
        ...selection,
        batchId: 'batch',
        shot: 'hero',
        index: 1,
        total: 1,
        revision: 'v1',
      },
    }
    expect(productSelectionFromTask(task)).toEqual(selection)
    expect('batchId' in productSelectionFromTask(task)).toBe(false)
  }
})

it('rejects malformed recovery options before they can be resubmitted', () => {
  expect(
    validProductSelection({ ...productToolDefaults('product-recolor'), targetColor: 'red' }),
  ).toBe(false)
  expect(validProductSelection({ ...productToolDefaults('detail-page'), modules: ['core'] })).toBe(
    false,
  )
  expect(
    validProductSelection({
      ...productToolDefaults('hot-seller-replicate'),
      replication: 'unknown',
    }),
  ).toBe(false)
  expect(
    validProductSelection({ ...productToolDefaults('product-retouch'), optimizations: ['unsafe'] }),
  ).toBe(false)
})

function moduleTask(index: number, width = 1000, height = 500): ImageToolTask {
  return {
    ...imageToolReuse.task,
    status: 'succeeded',
    productSet: {
      ...productToolDefaults('detail-page'),
      batchId: 'batch',
      shot: index === 1 ? 'hero' : 'core',
      index,
      total: 2,
      revision: 'v1',
    },
    result: {
      id: `asset-${index}`,
      url: `/api/v1/image-assets/asset-${index}`,
      width,
      height,
      contentType: 'image/png',
      byteSize: 100,
      createdAt: '2026-11-06T00:00:00Z',
    },
  }
}
it('orders complete modules and preserves their aspect ratios in a bounded long-page export', () => {
  const layout = detailPageLayout([moduleTask(2, 2000, 1000), moduleTask(1)])
  expect(layout.width).toBe(1000)
  expect(layout.height).toBe(1000)
  expect(layout.items.map((item) => [item.task.productSet?.index, item.y, item.height])).toEqual([
    [1, 0, 500],
    [2, 500, 500],
  ])
})
it('does not export partial, uncertain, mixed or excessively large detail pages', () => {
  expect(() => detailPageLayout([moduleTask(1)])).toThrow('尚未完整归档')
  expect(() =>
    detailPageLayout([moduleTask(1), { ...moduleTask(2), status: 'uncertain' }]),
  ).toThrow('尚未完整归档')
  expect(() =>
    detailPageLayout([
      moduleTask(1),
      { ...moduleTask(2), productSet: { ...moduleTask(2).productSet!, batchId: 'other' } },
    ]),
  ).toThrow('尚未完整归档')
  expect(() => detailPageLayout([moduleTask(1, 1000, 13000), moduleTask(2, 1000, 13000)])).toThrow(
    '尺寸过大',
  )
})

it('keeps source aspect using a supported ratio or the model auto option', () => {
  expect(
    closestProductRatio([{ value: '1:1' }, { value: '16:9' }, { value: '9:16' }], 1600, 900),
  ).toBe('16:9')
  expect(closestProductRatio([{ value: 'auto' }, { value: '16:9' }], 1600, 900)).toBe('auto')
  expect(closestProductRatio([{ value: 'unsupported' }], 1600, 900)).toBeUndefined()
})
