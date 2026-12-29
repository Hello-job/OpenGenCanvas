import type { operations } from '@opengencanvas/contracts'

type Usage = operations['agentUsage']['responses'][200]['content']['application/json']
type UsageDay = Usage['days'][number]
export type UsageWeek = UsageDay & { endDate: string }

const dayMilliseconds = 86_400_000

export function fillUsageDays(usage: Usage): UsageDay[] {
  const byDate = new Map(usage.days.map((day) => [day.date, day]))
  const start = Date.parse(`${usage.startDate}T00:00:00Z`)
  const end = Date.parse(`${usage.endDate}T00:00:00Z`)
  return Array.from({ length: (end - start) / dayMilliseconds + 1 }, (_, index) => {
    const date = new Date(start + index * dayMilliseconds).toISOString().slice(0, 10)
    return byDate.get(date) ?? { date, sessions: 0, tokens: 0 }
  })
}

export function groupUsageWeeks(days: readonly UsageDay[]): UsageWeek[] {
  const weeks: UsageWeek[] = []
  for (const day of days) {
    const week = weeks.at(-1)
    if (!week || new Date(`${day.date}T00:00:00Z`).getUTCDay() === 1) {
      weeks.push({ ...day, endDate: day.date })
    } else {
      week.endDate = day.date
      week.sessions += day.sessions
      week.tokens += day.tokens
    }
  }
  return weeks
}

export function accumulateUsageWeeks(
  weeks: readonly UsageWeek[],
  { totalSessions, totalTokens }: Pick<Usage, 'totalSessions' | 'totalTokens'>,
): UsageWeek[] {
  // All-time totals include activity before the first visible week.
  let sessions = totalSessions - weeks.reduce((sum, week) => sum + week.sessions, 0)
  let tokens = totalTokens - weeks.reduce((sum, week) => sum + week.tokens, 0)
  return weeks.map((week) => {
    sessions += week.sessions
    tokens += week.tokens
    return { ...week, sessions, tokens }
  })
}
