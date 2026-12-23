import { describe, expect, it } from 'vitest'
import { describeBudget } from '@/i18n/messages/billing'
import { orderTotals, summarizeEntries } from '@openmera/client/lib/credits/wallet'
import type { CreditExecution, CreditStatement } from '@openmera/client/types/credits'

describe('wallet-facing authorization', () => {
  it('limits the hold before validating funds without rounding', () => {
    const estimate = {
      amount: '15000',
      firstCall: '1250',
      available: '15000',
      calls: 16,
      budgetCeiling: '20000',
      runLimit: '15000',
    }
    const result = describeBudget(estimate, true)
    expect(result.blocked).toBe(false)
    expect(result.blocker).toBeUndefined()
    expect(result.summary).toContain('0.015 积分')
    expect(result.detail).toContain('整轮上限 0.015')
    const short = describeBudget({ ...estimate, available: '14999' }, false)
    expect(short.blocked).toBe(true)
    expect(short.blocker).toBe('balance')
    expect(short.detail).toContain('余额还差 0.000001 积分')
    expect(describeBudget({ ...estimate, amount: '1249' }, false).detail).toContain(
      '上限还差 0.000001 积分',
    )
    expect(describeBudget({ ...estimate, amount: '1249' }, false).summary).toContain('首次调用')
    expect(describeBudget({ ...estimate, amount: '1249' }, false).blocker).toBe('limit')
    expect(
      describeBudget({ ...estimate, available: '0', billingMode: 'shadow' }, false).blocker,
    ).toBeUndefined()
    expect(
      describeBudget({ ...estimate, available: '0', billingMode: 'shadow' }, false).blocked,
    ).toBe(false)
  })
  it('never counts a delegated call twice and only adds independent wallet debits', () => {
    const root = {
      mode: 'enforced',
      state: 'settled',
      consumed: '1250000',
      kind: 'agent',
    } as CreditExecution
    const details = [
      { ...root, kind: 'agent_model' },
      { ...root, kind: 'memory', mode: 'shadow' as const },
      { ...root, kind: 'image', consumed: '1' },
    ]
    expect(orderTotals({ ...root, details }).spent).toBe('1250001')
    expect(
      orderTotals({ ...root, state: 'uncertain', heldAmount: '17500', amount: '20000', details }),
    ).toMatchObject({ held: '17500', unknown: true, spent: '1' })
  })
  it('explains a release separately and never nets a departed member against a team pool', () => {
    const statement = {
      kind: 'settle',
      entries: [
        { accountId: 'team:x|member', availableDelta: '0', reservedDelta: '-20000000' },
        { accountId: 'team:x|member', availableDelta: '18750000', reservedDelta: '0' },
      ],
    } as CreditStatement
    expect(summarizeEntries(statement)[0].title).toBe('实扣 1.25 积分 · 释放 18.75')
    statement.entries[1].accountId = 'team:x|'
    expect(summarizeEntries(statement).map((r) => r.title)).toEqual(['冻结结转', '释放到账'])
  })
})
