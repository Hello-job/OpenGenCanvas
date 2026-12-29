import { expect, it } from 'vitest'
import { productBatchProgress, productBatchTitle } from '@/lib/product-set/history'
import { productToolDefaults } from '@opengencanvas/client/lib/product-set/tools'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import type { ProductHistoryBatch, ImageToolTask } from '@opengencanvas/client/types/image-tool'

const first: ImageToolTask = {
  ...imageToolReuse.task,
  userPrompt: '旅行水杯',
  productSet: {
    ...productToolDefaults('product-set'),
    batchId: 'batch',
    index: 1,
    total: 3,
    shot: 'white',
    revision: 'v1',
  },
}
const batch: ProductHistoryBatch = { id: first.id, createdAt: first.createdAt, tasks: [first] }
it('uses original product requirements instead of the expanded per-shot recipe as the history title', () => {
  expect(productBatchTitle(batch)).toBe('旅行水杯')
  expect(productBatchTitle({ ...batch, tasks: [{ ...first, userPrompt: '' }] })).toBe('商品套图')
})
it('keeps incomplete and uncertain members visible in batch progress', () => {
  expect(productBatchProgress(batch)).toMatchObject({ total: 3, done: 0, uncertain: 1, missing: 2 })
  const mixed = {
    ...batch,
    tasks: [
      first,
      { ...first, id: '2', status: 'failed' as const },
      { ...first, id: '3', status: 'saving' as const },
    ],
  }
  expect(productBatchProgress(mixed)).toMatchObject({
    total: 3,
    done: 0,
    failed: 1,
    active: 1,
    missing: 0,
  })
  expect(productBatchProgress(mixed).label).toContain('待核对 1')
})
