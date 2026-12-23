import { expect, it } from 'vitest'
import { documentLimitError } from '../utils/document-limits'

it('uses the selected model for count, per-document size and combined original bytes', () => {
  const limits = { count: 5, singleMB: 2, totalMB: 5 }
  const mb = 1024 * 1024
  expect(documentLimitError(limits, 5, Array(5).fill(mb))).toBe('')
  expect(documentLimitError(limits, 6, Array(6).fill(1))).toContain('5 个文档')
  expect(documentLimitError(limits, 1, [2 * mb + 1])).toContain('2 MB')
  expect(documentLimitError(limits, 3, [2 * mb, 2 * mb, mb + 1])).toContain('5 MB')
  expect(documentLimitError({ ...limits, count: 0 }, 1, [1])).toContain('无法引用文档')
  expect(documentLimitError(undefined, 0, [])).toBe('')
})
