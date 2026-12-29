import { billing } from '@/i18n/messages/billing'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useState } from 'react'
import { useAgentUsage } from '@/pages/auth/hooks/use-agent-usage'
import {
  accumulateUsageWeeks,
  fillUsageDays,
  groupUsageWeeks,
  type UsageWeek,
} from '@/pages/auth/utils/usage-history'
import { UsagePeriodChart } from '@/pages/auth/components/usage-period-chart'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { HeatCalendar } from '@opengencanvas/ui/components/ui/beui/heat-calendar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'

const numberFormat = new Intl.NumberFormat('zh-CN')
const compactTokenFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const tokenUnits = [
  { size: 100_000_000, suffix: '亿' },
  { size: 10_000, suffix: '万' },
]
const metrics = [
  { id: 'sessions', label: '累计会话', total: 'totalSessions' },
  { id: 'tokens', label: '累计 Token 消耗', total: 'totalTokens' },
] as const
const views = [
  { id: 'daily', label: '每天' },
  { id: 'weekly', label: '每周' },
  { id: 'cumulative', label: '累计总量' },
] as const

function formatTokenCount(count: number) {
  const unit = tokenUnits.find(({ size }) => count >= size)
  return unit
    ? `${compactTokenFormat.format(count / unit.size)}${unit.suffix}`
    : numberFormat.format(count)
}

function formatUsageDetail({ sessions, tokens }: Pick<UsageWeek, 'sessions' | 'tokens'>) {
  return `${numberFormat.format(sessions)} 次会话 · ${formatTokenCount(tokens)} Token`
}

export function AccountUsage({ userId }: { userId: string }) {
  const usage = useAgentUsage(userId)
  const [metric, setMetric] = useState<(typeof metrics)[number]['id']>('sessions')
  const [view, setView] = useState('daily')

  if (usage.isError) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Alert className="text-error">{usage.error.message}</Alert>
        <Button
          variant="ghost"
          size="sm"
          disabled={usage.isFetching}
          onClick={() => void usage.refetch()}
        >
          重试
        </Button>
      </div>
    )
  }
  if (!usage.data) {
    return (
      <div
        role="status"
        aria-label="正在读取使用情况"
        className="flex h-24 items-center justify-center"
      >
        <Spinner aria-hidden="true" className="text-muted-foreground" />
      </div>
    )
  }

  const { data } = usage
  const days = fillUsageDays(data)
  const weeks = view === 'daily' ? [] : groupUsageWeeks(days)
  const periods = view === 'cumulative' ? accumulateUsageWeeks(weeks, data) : weeks
  const metricName = metric === 'sessions' ? '会话' : 'Token 消耗'

  return (
    <div className="max-w-[67.5rem] space-y-6">
      <p className="text-sm text-muted-foreground">
        {data.missingUsage ? (
          <>有 {data.missingUsage} 条模型记录缺少 Token 用量。按次计费仍可能产生费用。</>
        ) : (
          billing.usage
        )}{' '}
        <a href="/credits" className="underline">
          查看积分账单
        </a>
      </p>
      <div role="group" aria-label="使用情况指标" className="grid grid-cols-2 gap-2">
        {metrics.map(({ id, label, total }) => {
          const count = data[total]
          const exact = numberFormat.format(count)
          const display = id === 'tokens' ? formatTokenCount(count) : exact
          const button = (
            <Button
              key={id}
              variant="outline"
              aria-pressed={metric === id}
              className={cn(
                'h-auto min-h-16 flex-col items-start gap-1 px-3 py-2 text-left',
                metric === id && 'border-selection bg-nav-active',
              )}
              onClick={() => setMetric(id)}
            >
              <span className="text-sm font-normal text-muted-foreground">{label}</span>
              <span className="max-w-full text-sm font-semibold break-all tabular-nums">
                {display}
              </span>
            </Button>
          )

          if (id === 'sessions') return button
          return (
            <Tooltip key={id} content={display !== exact ? `${exact} Token` : undefined}>
              {button}
            </Tooltip>
          )
        })}
      </div>
      <Tabs value={view} onValueChange={setView} variant="segment">
        <TabsList
          aria-label="统计视图"
          wrapperClassName="ml-auto w-fit"
          className="gap-1 bg-transparent p-0"
        >
          {views.map(({ id, label }) => (
            <TabsTrigger
              key={id}
              value={id}
              className="border border-transparent px-2 focus-visible:ring-1 focus-visible:ring-ring aria-selected:border-border"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {views.map(({ id }) => (
          <TabsContent key={id} value={id} className="mt-2">
            {view === id &&
              (id === 'daily' ? (
                <HeatCalendar
                  days={days.map((day) => ({
                    date: day.date,
                    value: day[metric],
                    detail: formatUsageDetail(day),
                  }))}
                  label={`每日${metric === 'tokens' ? ' ' : ''}${metricName}`}
                />
              ) : (
                <UsagePeriodChart
                  weeks={periods}
                  metric={metric}
                  cumulative={id === 'cumulative'}
                  label={`${id === 'weekly' ? '每周' : '累计'}${metric === 'tokens' ? ' ' : ''}${metricName}`}
                  formatValue={
                    metric === 'tokens' ? formatTokenCount : (value) => numberFormat.format(value)
                  }
                  formatDetail={formatUsageDetail}
                />
              ))}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
