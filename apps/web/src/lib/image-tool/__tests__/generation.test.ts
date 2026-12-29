import { expect, it } from 'vitest'
import { imageToolIssue, imageToolReuseSettings } from '@/lib/image-tool/generation'
import { billingLabel } from '@opengencanvas/client/lib/credits/execution'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import { builtinModels } from '@tests/fixtures/models'
import type { CreditReceipt } from '@opengencanvas/client/types/credits'

it('restores the immutable input without silently upgrading the model revision', () => {
  const restored = imageToolReuseSettings(imageToolReuse)
  expect(restored.parameters).toEqual(imageToolReuse.task.parameters)
  expect(restored.templateRevision).toBe('historical-revision')
  restored.parameters.ratio = '1:1'
  expect(imageToolReuse.task.parameters.ratio).toBe('16:9')
  expect(imageToolIssue(builtinModels[0], restored, imageToolReuse.task.prompt, 1)).toContain(
    '模型配置已更新',
  )
  expect(imageToolIssue(undefined, restored, imageToolReuse.task.prompt, 1)).toContain(
    '原模型已停用',
  )
})

it('rejects missing references or invalid parameters before replacing any draft', () => {
  expect(() => imageToolReuseSettings({ ...imageToolReuse, references: [] })).toThrow(
    '历史输入不完整',
  )
  expect(() =>
    imageToolReuseSettings({
      ...imageToolReuse,
      task: { ...imageToolReuse.task, parameters: { ratio: Number.NaN } },
    }),
  ).toThrow('历史参数格式无效')
})

it('does not present the full quote as the cost of a failed or unresolved generation', () => {
  const receipt: CreditReceipt = {
    id: 'charge',
    mode: 'shadow',
    state: 'uncertain',
    pricingStatus: 'quoted',
    pricingReason: '',
    quoteId: null,
    priceRevisionId: null,
    amount: '1000',
    consumed: null,
    upstreamState: 'failed',
    reason: 'upstream_input_billed',
  }
  expect(billingLabel(receipt)).toBe('输入费用待核对')
  expect(billingLabel({ ...receipt, reason: 'upstream_generation_failed' })).toBe('费用待核对')
  expect(billingLabel({ ...receipt, state: 'released', consumed: '0' })).toBe('影子已释放 · 0 积分')
})

it('restores seven-shot ecommerce inputs while keeping ordinary batches capped at four', () => {
  expect(() => imageToolReuseSettings({ ...imageToolReuse, count: 7 })).toThrow('历史输入不完整')
  const task = {
    ...imageToolReuse.task,
    productSet: {
      platform: 'amazon' as const,
      language: 'en' as const,
      mode: 'smart' as const,
      white: 1,
      scene: 2,
      selling: 2,
      detail: 2,
      batchId: 'batch',
      shot: 'white' as const,
      index: 1,
      total: 7,
      revision: 'product-set-v1',
    },
  }
  expect(imageToolReuseSettings({ ...imageToolReuse, task, count: 7 }).templateRevision).toBe(
    'historical-revision',
  )
})
