import { expect, it } from 'vitest'
import {
  ecommerceConfigurationIssue,
  ecommerceModelEligible,
  ecommerceSettings,
} from '@opengencanvas/client/lib/product-set/configuration'
import { builtinModels } from '@tests/fixtures/models'
import type { EcommercePublicConfig } from '@opengencanvas/client/types/ecommerce'

const config: EcommercePublicConfig = {
  tool: 'product-set',
  version: 4,
  available: true,
  reason: '',
  model: builtinModels[0],
  parameters: { resolution: '2K', ratio: '1:1' },
}
it('uses admin parameters and only preserves a valid business aspect ratio', () => {
  const previous = {
    modelId: 'old',
    templateRevision: 'old',
    parameters: { resolution: '4K', ratio: '16:9' },
    drafts: {},
  }
  const next = ecommerceSettings(config, previous)
  expect(next.modelId).toBe(config.model!.id)
  expect(next.parameters).toEqual({ resolution: '2K', ratio: '16:9' })
  expect(
    ecommerceSettings(config, { ...previous, parameters: { ratio: 'unsupported' } }).parameters
      .ratio,
  ).toBe('1:1')
})
it('requires explicit review when binding, model revision or backend-owned parameters change', () => {
  const settings = ecommerceSettings(config)
  expect(ecommerceConfigurationIssue(config, settings, 4)).toBe('')
  expect(ecommerceConfigurationIssue(config, settings, 3)).toContain('配置已更新')
  expect(ecommerceConfigurationIssue(config, { ...settings, modelId: 'other' }, 4)).toContain(
    '配置已更新',
  )
  expect(
    ecommerceConfigurationIssue(
      config,
      { ...settings, parameters: { ...settings.parameters, resolution: '4K' } },
      4,
    ),
  ).toContain('配置已更新')
})
it('never selects a different model when a tool is unconfigured, disabled or unavailable', () => {
  for (const reason of [
    'unconfigured',
    'disabled',
    'model_unavailable',
    'model_changed',
  ] as const) {
    const unavailable = { ...config, available: false, model: undefined, reason }
    expect(ecommerceConfigurationIssue(unavailable)).not.toBe('')
    expect(() => ecommerceSettings(unavailable)).toThrow('该功能当前不可用')
  }
})
it('filters unsupported reference requirements for each tool in the admin picker', () => {
  expect(ecommerceModelEligible({ ...builtinModels[0], maxImages: 1 }, 'product-retouch')).toBe(
    true,
  )
  expect(
    ecommerceModelEligible({ ...builtinModels[0], maxImages: 1 }, 'hot-seller-replicate'),
  ).toBe(false)
  expect(ecommerceModelEligible({ ...builtinModels[0], minImages: 2 }, 'product-recolor')).toBe(
    false,
  )
  expect(ecommerceModelEligible({ ...builtinModels[0], maxVideos: 1 }, 'product-set')).toBe(false)
})
