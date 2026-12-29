import { it, expect } from 'vitest'
import { priceChange } from '../utils/price-change'
import type { CreditPriceRule } from '@opengencanvas/client/types/credits'
const base: CreditPriceRule = {
  when: { ratio: '1:1', size: '1K' },
  unit: 'request',
  rate: '1000000',
  free: false,
}
it('only compares matching specifications and keeps the upper bound at two decimals', () => {
  const result = priceChange([
    { before: [base], after: [{ ...base, rate: '1025001', when: { size: '1K', ratio: '1:1' } }] },
    { before: [base], after: [{ ...base, rate: '20000000', unit: 'second' }] },
    { after: [base] },
  ])
  expect(result).toEqual({ maximum: '2.51%', comparableRates: 1, added: 1, other: 1 })
})
