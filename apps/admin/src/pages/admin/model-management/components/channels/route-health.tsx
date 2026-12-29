import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import type { components } from '@opengencanvas/contracts'
import type { useRouteHealth } from '../../hooks/use-route-health'

const causes: Record<string, string> = {
  authorization: '认证失败',
  model_not_found: '型号不可用',
  rate_limited: '请求限流',
  upstream_failures: '上游连续失败',
}

export function holdLabel(block: components['schemas']['RouteBlock']) {
  return `${block.level === 'channel' ? '渠道' : '型号'}暂停 · ${causes[block.reason] ?? block.reason} · 至 ${new Date(block.until).toLocaleString('zh-CN')}`
}

export function RouteHealth({
  health,
  id,
}: {
  health: ReturnType<typeof useRouteHealth>
  id: string
}) {
  if (health.isError) return <span role="alert">调度统计读取失败</span>
  const row = health.data?.get(id)
  if (!row) return <span>—</span>
  const known = row.succeeded + row.failed
  return (
    <div className="text-sm text-muted-foreground">
      {row.block && <div className="text-foreground">{holdLabel(row.block)}</div>}
      {known ? (
        <>
          成功 {row.succeeded}/{known}（{((100 * row.succeeded) / known).toFixed(1)}%） · 平均完成{' '}
          {(row.averageDurationMs / 1000).toFixed(1)} 秒
        </>
      ) : (
        '—'
      )}
      {row.requests24h > 0 && (
        <Tooltip
          content={[
            row.recentOutcomes?.join(' · '),
            row.latestError,
            row.latestFailureAt && new Date(row.latestFailureAt).toLocaleString('zh-CN'),
          ]
            .filter(Boolean)
            .join(' / ')}
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1 -ml-2 px-2 text-muted-foreground"
          >
            24 小时 {row.requests24h} 次
            {row.known24h > 0 &&
              ` · 成功 ${((100 * row.succeeded24h) / row.known24h).toFixed(1)}% · P95 ${(row.p95DurationMs24h / 1000).toFixed(1)} 秒`}
          </Button>
        </Tooltip>
      )}
      {row.uncertain > 0 && <> · 待核对 {row.uncertain}</>}
    </div>
  )
}
