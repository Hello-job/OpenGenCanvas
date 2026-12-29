import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { billingMessages } from '@/i18n/messages/billing'
import { Accounting } from './accounting'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { directory } from '../../services/sales'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Wallet } from 'lucide-react'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import type { components } from '@opengencanvas/contracts'
import { FormSelect } from '@/components/ui/form-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { readFinance } from '../../services/finance'
import {
  AdminTablePanel,
  AdminRefresh,
  AdminToolbar,
  AdminSearch,
} from '../../../components/list-layout'
import { Pagination } from '@/pages/admin/components/pagination'
import { AdminError } from '@/pages/admin/components/request-error'

function yuan(
  value?: string,
  partial?: components['schemas']['CreditCoveredAmounts'],
  field: 'cost' | 'profit' = 'cost',
) {
  if (value !== undefined) return '¥' + value
  return partial ? `${partial.orders} 单小计 ¥${partial[field]}` : '—'
}

function cash(fen: string) {
  const value = BigInt(fen)
  return '¥' + String(value / 100n) + '.' + String(value % 100n).padStart(2, '0')
}
function Totals({
  data: t,
  expanded,
}: {
  expanded: boolean
  data: components['schemas']['CreditFinanceTotals']
}) {
  return (
    <>
      <TableCell>{t.settled}</TableCell>
      <TableCell>{formatCredits(t.revenue)}</TableCell>
      <TableCell>
        {t.estimated} / {t.settled}
      </TableCell>
      <TableCell>{yuan(t.estimatedCny, t.partialEstimate)}</TableCell>
      <TableCell>{yuan(t.estimatedProfit, t.partialEstimate, 'profit')}</TableCell>
      {expanded && (
        <>
          <TableCell>
            {t.receipted} / {t.settled}
          </TableCell>
          <TableCell>{yuan(t.receiptCny, t.partialReceipt)}</TableCell>
          <TableCell>{yuan(t.receiptProfit, t.partialReceipt, 'profit')}</TableCell>
          <TableCell>{t.quotaReceipts}</TableCell>
          <TableCell>{t.unknown}</TableCell>
          <TableCell>{t.pending}</TableCell>
          <TableCell>{formatCredits(t.pendingAmount)}</TableCell>
          <TableCell>{t.released}</TableCell>
          <TableCell>{t.unsettledReceipts}</TableCell>
          <TableCell>{t.shadow}</TableCell>
          <TableCell>
            {t.embeddingCovered ?? 0}/{t.embeddings ?? 0} ·{' '}
            {t.embeddingCovered ? '¥' + t.embeddingCny : '—'}
          </TableCell>
          <TableCell>{t.corrections}</TableCell>
          <TableCell>{yuan(t.verifiedCny, t.partialVerified)}</TableCell>
          <TableCell>{yuan(t.verifiedProfit, t.partialVerified, 'profit')}</TableCell>
          <TableCell>{t.verifiedLossCny}</TableCell>
          <TableCell>{t.priorCostCny}</TableCell>
          <TableCell>{t.requests}</TableCell>
          <TableCell>{percent(t.successfulRequests, t.endedRequests)}</TableCell>
          <TableCell>{percent(t.successfulOrders, t.completed)}</TableCell>
          <TableCell>{t.withUsage}</TableCell>
          <TableCell>{t.inputTokens}</TableCell>
          <TableCell>{t.outputTokens}</TableCell>
          <TableCell>{t.cachedTokens}</TableCell>
          <TableCell>{t.videoMs / 1000}</TableCell>
          <TableCell>{failure(t)}</TableCell>
          <TableCell>{t.p95Ms ?? '—'}</TableCell>
          <TableCell>
            {t.lossOrders} · ¥{t.lossCny}
          </TableCell>
          <TableCell>{t.compared ? t.compared + ' · ¥' + t.differenceCny : '—'}</TableCell>
        </>
      )}
    </>
  )
}

type TotalsRow = components['schemas']['CreditFinanceTotals']
const percent = (n: number, d: number) => (d ? ((n / d) * 100).toFixed(2) + '%' : '—')
const moreTitles = [
  '平台向量覆盖与成本（元）',
  '已核定订单',
  '核定或回执成本（元）',
  '核定或回执毛利（元）',
  '核定或回执释放损失（元）',
  '此前线路已知成本（元）',
  '派发次数',
  '派发成功率',
  '订单成功率',
  '有用量订单',
  '输入 Token',
  '输出 Token',
  '缓存 Token',
  '视频秒',
]
const failure = (t: TotalsRow) =>
  t.completed ? ((100 * t.failed) / t.completed).toFixed(2) + '%' : '—'
const labels = {
  actor: '用户 ID',
  model: '前台或直选模型 ID',
  channel: '渠道模型 ID',
  kind: '类型',
  action: '动作',
}
const defaults = {
  from: '',
  to: '',
  basis: 'created',
  actor: '',
  model: '',
  channel: '',
  kind: '',
  action: '',
  group: '',
}
function exportReport(report: components['schemas']['CreditFinance'], daily: boolean) {
  const data = (t: TotalsRow) => [
    t.settled,
    formatCredits(t.revenue),
    t.estimated,
    t.estimatedCny ?? t.partialEstimate?.cost,
    t.estimatedProfit ?? t.partialEstimate?.profit,
    t.receipted,
    t.receiptCny ?? t.partialReceipt?.cost,
    t.receiptProfit ?? t.partialReceipt?.profit,
    t.quotaReceipts,
    t.unknown,
    t.pending,
    formatCredits(t.pendingAmount),
    t.released,
    t.unsettledReceipts,
    t.shadow,
    (t.embeddingCovered ?? 0) +
      '/' +
      (t.embeddings ?? 0) +
      ' · ' +
      (t.embeddingCovered ? t.embeddingCny : '—'),
    t.corrections,
    t.verifiedCny ?? t.partialVerified?.cost,
    t.verifiedProfit ?? t.partialVerified?.profit,
    t.verifiedLossCny,
    t.priorCostCny,
    t.requests,
    percent(t.successfulRequests, t.endedRequests),
    percent(t.successfulOrders, t.completed),
    t.withUsage,
    t.inputTokens,
    t.outputTokens,
    t.cachedTokens,
    t.videoMs / 1000,
    t.failed,
    t.completed,
    t.p95Ms,
    t.lossOrders,
    t.lossCny,
    t.compared,
    t.differenceCny,
  ]
  const titles = [
    '已结算',
    '实扣积分',
    '估算覆盖',
    '覆盖估算成本',
    '覆盖估算毛利',
    '回执覆盖',
    '覆盖回执成本',
    '覆盖回执毛利',
    '额度回执',
    billingMessages.unknownCost,
    '待结算',
    '待结算报价积分',
    '已释放',
    '未结算回执',
    '试算',
    ...moreTitles,
    '失败',
    '已结束',
    'P95 毫秒',
    '释放有损单',
    '已知损失元',
    '可比订单',
    '回执减估算元',
  ]
  const rows = daily
    ? [['日期', ...titles], ...report.trend.map((t) => [t.date, ...data(t)])]
    : [
        ['模型 ID', daily ? '日期' : '模型', '渠道模型 ID', '渠道', '上游型号', ...titles],
        ...report.items.map((t) => [
          t.modelId,
          t.modelName,
          t.channelModelId,
          t.channelName,
          t.upstreamModel,
          ...data(t),
        ]),
      ]
  const csv = rows
    .map((row) =>
      row
        .map((v) => {
          const s = String(v ?? '')
          const safe = /^[\s]*[=+@-]/.test(s) && !/^-[0-9]+(?:\.[0-9]+)?$/.test(s) ? "'" + s : s
          return '"' + safe.replaceAll('"', '""') + '"'
        })
        .join(','),
    )
    .join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = daily ? 'daily.csv' : 'channels.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function Finance({ userId }: { userId: string }) {
  const [draft, setDraft] = useState(defaults)
  const [filters, setFilters] = useState(defaults)
  const [expanded, setExpanded] = useState(false)
  const [daily, setDaily] = useState(false)
  const groups = useQuery({
    queryKey: ['sales', userId, 'finance'],
    queryFn: ({ signal }) => directory('', 0, signal),
    retry: false,
  })
  const [days, setDays] = useState(30)
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('')
  const q = useQuery({
    queryKey: ['admin-credit-finance', userId, days, filters],
    queryFn: ({ signal }) => readFinance(days, signal, filters),
    retry: false,
  })
  const period = q.data?.period
  const search = filter.trim().toLowerCase()
  const rows = daily
    ? (q.data?.trend ?? []).map((t) => ({
        ...t,
        modelId: t.date,
        modelName: t.date,
        channelModelId: '',
        channelName: '—',
        upstreamModel: '',
      }))
    : (q.data?.items ?? []).filter((row) =>
        [row.modelName, row.channelName, row.upstreamModel, row.modelId, row.channelModelId].some(
          (value) => value.toLowerCase().includes(search),
        ),
      )
  const extraCount = (Object.keys(labels) as (keyof typeof labels)[]).filter(
    (key) => filters[key],
  ).length
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 20) - 1))
  return (
    <>
      <div className="mb-3 rounded-content bg-panel">
        <Accounting report={q.data} />
        <form
          className="admin-toolbar grid gap-2 border-t border-line p-4 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault()
            setFilters(draft)
            setPage(0)
          }}
        >
          <FormSelect
            aria-label="时间口径"
            value={draft.basis}
            onValueChange={(basis) => setDraft({ ...draft, basis })}
          >
            <option value="created">下单日</option>
            <option value="settled">结算或释放日</option>
          </FormSelect>
          <Input
            type="date"
            aria-label="起始日期（北京时间）"
            value={draft.from}
            required={!!draft.to}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
          <Input
            type="date"
            aria-label="结束日期（北京时间）"
            min={draft.from}
            value={draft.to}
            required={!!draft.from}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
          <FormSelect
            aria-label="销售组"
            value={draft.group || 'all'}
            onValueChange={(group) => setDraft({ ...draft, group: group === 'all' ? '' : group })}
          >
            <option value="all">全部销售组</option>
            {groups.data?.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </FormSelect>
          <details className="col-span-full sm:col-end-[-2]">
            <summary>
              {w.moreConditions}
              {extraCount > 0 && (
                <span className="bg-admin-tint text-admin-emphasis rounded-control px-2 text-xs">
                  {extraCount}
                </span>
              )}
            </summary>
            <div className="grid gap-2 py-2 sm:grid-cols-2 lg:grid-cols-4">
              {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
                <Input
                  key={k}
                  aria-label={labels[k]}
                  placeholder={labels[k]}
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
              ))}
            </div>
          </details>
          <div className="flex items-start justify-end gap-2">
            <Button type="submit" size="sm">
              筛选
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setFilters(defaults)
                setDraft(defaults)
                setFilter('')
                setPage(0)
              }}
            >
              重置
            </Button>
          </div>
        </form>
      </div>
      <AdminError error={groups.error?.message ?? ''} />
      <AdminError error={q.error?.message ?? ''} retry={() => void q.refetch()} />
      {q.data && (
        <section
          aria-label="统计口径"
          className="mb-3 grid gap-1 rounded-content bg-panel px-4 py-2 text-sm text-soft tabular-nums"
        >
          <div>
            筛选合计（不含本地搜索） · 实扣 {formatCredits(q.data.total.revenue)} 积分 · 待结算{' '}
            {q.data.total.pending} 单 · {billingMessages.unknownCost} {q.data.total.unknown} 单 ·
            估算覆盖 {q.data.total.estimated}/{q.data.total.settled} · 金额回执覆盖{' '}
            {q.data.total.receipted}/{q.data.total.settled}
          </div>
          <details>
            <summary>{w.financeBasis}</summary>
            {period && (
              <>
                <div>
                  同期全站 · 充值实收 {cash(period.receivedFen)} · 已退款 {cash(period.refundedFen)}{' '}
                  · 注册和签到赠送 {formatCredits(period.granted)} 积分
                </div>
                <div>
                  平台承担的会话标题 · 已知用量 {period.titleUsage}/{period.titles} · 结果未知{' '}
                  {period.titleUnknown} · 成本未计入毛利
                </div>
              </>
            )}
            <div className="text-muted-foreground">
              毛利按积分面值估算。充值按收款时间、退款按退款时间汇总，仅受日期限制。缺少成本凭证的订单不计入对应小计。
            </div>
          </details>
        </section>
      )}
      <AdminToolbar>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setDaily(!daily)
            setFilter('')
            setPage(0)
          }}
        >
          {daily ? '按渠道' : '每日趋势'}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!q.data || !!search || q.isError}
          onClick={() => q.data && exportReport(q.data, daily)}
        >
          导出 CSV
        </Button>
        <AdminSearch
          disabled={daily}
          aria-label="搜索模型或渠道"
          placeholder="模型或渠道"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setPage(0)
          }}
        />
        <FormSelect
          disabled={!!filters.from}
          aria-label="滚动时间"
          value={String(days)}
          onValueChange={(v) => {
            setDays(Number(v))
            setPage(0)
          }}
        >
          {[7, 30, 90].map((n) => (
            <option value={n} key={n}>
              近 {n} 天
            </option>
          ))}
        </FormSelect>
        <Button
          className="ms-auto"
          size="sm"
          variant="outline"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? '精简列' : '显示全部指标'}
        </Button>
        <AdminRefresh disabled={q.isFetching} onClick={() => void q.refetch()} />
      </AdminToolbar>
      <AdminTablePanel
        label="经营统计"
        icon={Wallet}
        loading={q.isPending}
        empty={!rows.length && !q.isError}
        footer={<Pagination page={current} total={rows.length} onChange={setPage} />}
      >
        <Table className="whitespace-nowrap tabular-nums">
          <TableHeader>
            <tr>
              {[
                '模型',
                '实际渠道',
                '已结算',
                '实扣积分',
                '估算覆盖',
                '预估成本',
                '预估毛利',
                '金额回执覆盖',
                '回执成本',
                '回执毛利',
                '额度回执',
                billingMessages.unknownCost,
                '待结算',
                '待结算报价',
                '已释放',
                '未结算回执',
                '试算',
                ...moreTitles,
                '上游失败率',
                '订单 P95 毫秒',
                '释放有损单 · 已知损失',
                '可比单 · 回执减估算',
              ]
                .slice(0, expanded ? undefined : 7)
                .map((label) => (
                  <TableHead key={label}>{label}</TableHead>
                ))}
            </tr>
          </TableHeader>
          <TableBody>
            {!search && q.data && (
              <tr>
                <TableRowHeader>合计</TableRowHeader>
                <TableCell>—</TableCell>
                <Totals data={q.data.total} expanded={expanded} />
              </tr>
            )}
            {rows.slice(current * 20, (current + 1) * 20).map((row) => (
              <tr key={row.modelId + ':' + row.channelModelId + ':' + row.upstreamModel}>
                <TableRowHeader title={row.modelId}>
                  {row.modelName || row.modelId}
                  {expanded && !daily && (
                    <div className="text-xs text-muted-foreground select-all">{row.modelId}</div>
                  )}
                </TableRowHeader>
                <TableCell title={row.channelModelId}>
                  {row.channelName || '未知'}
                  <div className="text-muted-foreground">{row.upstreamModel}</div>
                </TableCell>
                <Totals data={row} expanded={expanded} />
              </tr>
            ))}
          </TableBody>
        </Table>
      </AdminTablePanel>
    </>
  )
}
