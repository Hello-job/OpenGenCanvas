import { expect, it } from 'vitest'
import { marketingSearch, marketingPrompt, readMarketingPrompt } from '../utils/marketing-presets'
import { studioSearch } from '@opengencanvas/client/lib/creative-studios'
import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'

const scopeId = 'team:shop'
const category = '营销与商品'
it('limits marketing presets to the tool entry and preserves normal and project links', () => {
  for (const preset of ['commerce-drama', 'product-photography', 'product-ad']) {
    expect(marketingSearch({ scopeId, category, preset })).toMatchObject({
      scopeId,
      category,
      preset,
    })
  }
  for (const value of [
    { scopeId },
    { scopeId, preset: 'product-swap' },
    { scopeId, preset: '__proto__' },
    { scopeId, project: '00000000-0000-4000-8000-000000000003', preset: 'commerce-drama' },
    { scopeId, tool: 'product-retouch', preset: 'product-ad' },
  ])
    expect(marketingSearch(value)).toEqual(studioSearch(value))
})

it.each([
  ['commerce-drama', '带货短剧', '剧情开场', '角色'],
  ['product-photography', '商品摄影图', '布光', '参考'],
  ['product-ad', '产品TVC', '展示方式', '参考'],
] as const)(
  'builds and restores the %s task without accumulating directives',
  (preset, style, label, role) => {
    const tool = copy.presets[preset]
    const brief = '纸盒有压纹\n侧面印刷保留'
    for (const choice of tool.choices) {
      const prompt = marketingPrompt(preset, choice, brief, true)
      expect(prompt).toContain('图1为商品，图2为' + role)
      expect(prompt).toContain('营销风格：' + style)
      expect(prompt).toContain(label + '：' + choice)
      expect(prompt).toContain(tool.direction)
      expect(readMarketingPrompt(preset, prompt)).toEqual({ choice, brief })
    }
    const noRef = marketingPrompt(preset, tool.choices[0], '', false)
    expect(noRef).not.toContain('图2')
    expect(readMarketingPrompt(preset, noRef).brief).toBe('')
    expect(readMarketingPrompt(preset, brief).brief).toBe(brief)
  },
)

it('restores narrative style and selling points separately and never sends video options to photography', () => {
  const details = { dramaStyle: '悬疑反转', sellingPoints: '折叠后长 18 厘米' }
  const brief = '补充卖点：属于原始多行正文'
  const prompt = marketingPrompt('commerce-drama', '场景冲突', brief, false, details)
  expect(prompt).toContain('剧情风格：悬疑反转')
  expect(prompt).toContain('补充卖点：折叠后长 18 厘米')
  expect(readMarketingPrompt('commerce-drama', prompt)).toEqual({
    choice: '场景冲突',
    brief,
    ...details,
  })
  const photo = marketingPrompt('product-photography', '影棚柔光', '', false, details)
  expect(photo).not.toContain(details.dramaStyle)
  expect(photo).not.toContain(details.sellingPoints)
  const ad = marketingPrompt('product-ad', '使用演示', '', false, details)
  expect(ad).not.toContain(details.dramaStyle)
  expect(ad).toContain(details.sellingPoints)
})
