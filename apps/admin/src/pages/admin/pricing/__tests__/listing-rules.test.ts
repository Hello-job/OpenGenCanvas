import { expect, it } from 'vitest'
import { newOffer, offerOptions, buildOffer } from '../utils/listing-rules'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
function target(kind: string, tokenMetering = false, fields: unknown[] = [], audioMode?: string) {
  return offerOptions({
    model: { kind, fields, audioMode },
    actions: ['generation'],
    tokenMetering,
  } as unknown as CreditPriceModel)
}
it('按网关能力生成独立的推理、压缩和记忆售价，不复制采购价', () => {
  const draft = newOffer()
  draft.sale = { rate: '', input: '2.012345', output: '8', cachedInput: '0' }
  const rules = buildOffer(draft, target('chat', true))
  expect(rules.map((r) => r.action)).toEqual(['inference', 'compaction', 'memory_extraction'])
  expect(rules[0].tokens).toEqual({ input: '2012345', output: '8000000', cachedInput: '0' })
  expect(rules[0]).not.toHaveProperty('cost')
  expect(target('chat').units).toEqual(['request'])
})
it('非法单价不能意外变成免费', () => {
  const d = newOffer()
  for (const value of ['', '0', '0.0000001', '1e5', '-1']) {
    d.sale.rate = value
    expect(() => buildOffer(d, target('image'))).toThrow(/积分/)
  }
  d.mode = 'free'
  expect(buildOffer(d, target('image'))[0]).toMatchObject({
    unit: 'request',
    rate: '0',
    free: true,
  })
})
it('音频和按量媒体继承计量能力，媒体 Token 需要上限', () => {
  expect(target('audio', false, [], 'tts').units[0]).toBe('kilochars')
  expect(target('audio', false, [], 'music').units).toEqual(['request'])
  const d = newOffer()
  d.mode = 'token'
  d.sale.input = '1'
  d.sale.output = '5'
  expect(() => buildOffer(d, target('image', true))).toThrow(/预留上限/)
  d.reserve = '3.2'
  expect(buildOffer(d, target('image', true))[0].reserve).toBe('3200000')
  expect(() => buildOffer(d, target('image'))).toThrow(/计价方式/)
})
it('从网关获取分档条件，禁止残缺的动态售价', () => {
  const options = target('video', false, [
    { key: 'duration', kind: 'choices', options: [{ value: 5 }] },
    { key: 'resolution', kind: 'choices', options: [{ value: '720p' }, { value: '1080p' }] },
  ])
  expect(options.units[0]).toBe('second')
  expect(options.capabilities.request).toContain('duration')
  expect(options.capabilities.request).not.toContain('param_resolution')
  const d = newOffer()
  d.mode = 'expression'
  d.axis = 'resolution'
  d.tiers = { '"720p"': { plugin: 'request', formula: 'duration * 0.25' } }
  expect(() => buildOffer(d, options)).toThrow(/公式/)
  d.tiers['"1080p"'] = { plugin: 'request', formula: 'duration * 0.5' }
  expect(buildOffer(d, options).map((rule) => rule.when)).toEqual([
    { resolution: '720p' },
    { resolution: '1080p' },
  ])
})
