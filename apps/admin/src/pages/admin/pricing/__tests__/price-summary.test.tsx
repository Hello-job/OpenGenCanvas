import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { CreditPriceModel, CreditPriceRule } from '@opengencanvas/client/types/credits'
import { meterMessages } from '@/i18n/messages/metering'
import { PurchaseSummary } from '../components/listings/listing-editor'
import { PriceRateSummary } from '../components/supplier-pricing/supplier-rate-fields'

const formula = 'input_tokens * 0.2 + '.repeat(50) + 'output_tokens'

it('用户售价默认收起长公式，展开内容保留完整表达式和档位名称', () => {
  const rule = { program: { formula } } as CreditPriceRule
  const html = renderToStaticMarkup(<PriceRateSummary rule={rule} title="标准档" />)
  expect(html).toContain('标准档')
  expect(html).toContain('<wbr/>*')
  expect(html).toContain('<summary>' + meterMessages.title + '</summary>')
  expect(html).not.toMatch(/<details[^>]* open/)
  expect(html.replaceAll('<wbr/>', '')).toContain(formula + '</code>')
})

it('采购公式收起时依然展示采购币种', () => {
  const item = {
    model: { kind: 'image', revision: 'v1' },
    procurement: {
      templateRevision: 'v1',
      tiers: [{ program: { formula }, cost: { currency: 'USD' } }],
    },
  } as CreditPriceModel
  const html = renderToStaticMarkup(<PurchaseSummary item={item} />)
  expect(html).toContain('<summary>' + meterMessages.title + ' · USD</summary>')
  expect(html).not.toMatch(/<details[^>]* open/)
  expect(html.replaceAll('<wbr/>', '')).toContain(formula + '</code>')
})
