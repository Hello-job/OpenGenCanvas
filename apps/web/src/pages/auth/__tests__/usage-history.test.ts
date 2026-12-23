import { describe, expect, it } from 'vitest'
import {
  accumulateUsageWeeks,
  fillUsageDays,
  groupUsageWeeks,
} from '@/pages/auth/utils/usage-history'

const usage = {
  startDate: '2025-12-31',
  endDate: '2026-01-06',
  totalSessions: 10,
  totalTokens: 200,
  days: [
    { date: '2025-12-31', sessions: 1, tokens: 20 },
    { date: '2026-01-04', sessions: 2, tokens: 30 },
    { date: '2026-01-05', sessions: 1, tokens: 50 },
  ],
}

describe('usage history', () => {
  it('fills missing days and groups partial Monday-based weeks across a year boundary', () => {
    const days = fillUsageDays(usage)

    expect(days).toHaveLength(7)
    expect(days[1]).toEqual({ date: '2026-01-01', sessions: 0, tokens: 0 })
    expect(groupUsageWeeks(days)).toEqual([
      { date: '2025-12-31', endDate: '2026-01-04', sessions: 3, tokens: 50 },
      { date: '2026-01-05', endDate: '2026-01-06', sessions: 1, tokens: 50 },
    ])
  })

  it('includes activity before the visible period and ends at the account totals', () => {
    const weeks = groupUsageWeeks(fillUsageDays(usage))

    expect(accumulateUsageWeeks(weeks, usage)).toEqual([
      { ...weeks[0], sessions: 9, tokens: 150 },
      { ...weeks[1], sessions: 10, tokens: 200 },
    ])
    expect(weeks[0]).toMatchObject({ sessions: 3, tokens: 50 })
  })
})
