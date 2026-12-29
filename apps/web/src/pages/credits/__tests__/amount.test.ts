import { describe, expect, it } from 'vitest'
import { formatCredits, parseCredits } from '@opengencanvas/client/lib/credits/amount'
describe('credit minor units', () => {
  it.each([
    ['0', '0'],
    ['7.75', '7750000'],
    ['1.001', '1001000'],
    ['0.009', '9000'],
    ['0.000001', '1'],
    ['9000000000', '9000000000000000'],
  ])('parses %s exactly', (value, minor) => {
    expect(parseCredits(value)).toBe(minor)
    expect(formatCredits(minor)).toBe(value)
  })
  it.each(['', '-1', '00.1', '1e3', '0.0000001', '9000000000.000001'])(
    'rejects ambiguous or out of range %s',
    (value) => expect(() => parseCredits(value)).toThrow(/积分/),
  )
  it('formats signed ledger deltas', () => {
    expect(formatCredits('-1001000')).toBe('-1.001')
    expect(formatCredits('-1000000')).toBe('-1')
  })
})
