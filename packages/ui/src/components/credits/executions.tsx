import { UserOrders } from './user-orders'
import { walletCopy } from '../../i18n/messages/billing'
import { useCreditJournal } from '@opengencanvas/client/hooks/use-credit-transfer'
import { ReviewDialog } from './review-dialog'
import { ReconcileBatchDialog } from './reconcile-batch-dialog'
import { CreditTableSurface } from './table-surface'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { X } from 'lucide-react'
import { APIError } from '@opengencanvas/client/services/api/auth'
import {
  listCreditExecutions,
  reconcileCreditExecution,
} from '@opengencanvas/client/services/api/credits'
import {
  billingModeLabels,
  executionStates,
  executionActions,
} from '@opengencanvas/client/lib/credits/execution'
import { formatCredits, parseCredits } from '@opengencanvas/client/lib/credits/amount'
import type { CreditExecution, CreditReconcileInput } from '@opengencanvas/client/types/credits'

const attemptStates: Record<string, string> = {
  submitting: '派发中',
  rejected: '未受理',
  processing: '处理中',
  saving: '保存中',
  succeeded: '已完成',
  failed: '失败',
  uncertain: '待核对',
  skipped: '已跳过',
}

const adminExecutionStates: typeof executionStates = {
  ...executionStates,
  reserved: '处理中',
  settled: '已完成',
  released: '未扣积分',
  legacy_exempt: '历史记录',
}
import { cn } from '@opengencanvas/ui/lib/utils'

function ReconcileDialog({
  charge,
  actor,
  close,
  saved,
}: {
  charge: CreditExecution
  actor: string
  close: () => void
  saved: () => Promise<void>
}) {
  const confirmAction = useAppConfirmation()

  const journal = useCreditJournal(`opengencanvas:credit-reconcile:${actor}:${charge.id}`)
  const key = journal.key
  const metered = charge.pricingStatus === 'metered'
  const debitsBalance = charge.mode === 'enforced'
  const needsAmount = metered || (debitsBalance && charge.amount !== '0')
  const [outcome, setOutcome] = useState<'settled' | 'released'>('settled')
  const [settlement, setSettlement] = useState(() =>
    metered ? '' : formatCredits(charge.amount ?? '0'),
  )
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [restored, setReady] = useState(false)
  const ready = restored && journal.ready
  const [pending, setPending] = useState<CreditReconcileInput | null>(null)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const running = useRef(false)
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(key)
      if (stored) {
        const body = JSON.parse(stored) as CreditReconcileInput
        if (
          typeof body.requestId !== 'string' ||
          !Number.isInteger(body.version) ||
          typeof body.reason !== 'string' ||
          !['settled', 'released'].includes(body.outcome)
        )
          throw new Error('invalid journal')
        setPending(body)
        setOutcome(body.outcome)
        setReason(body.reason)
        if (body.consumed !== undefined) setSettlement(formatCredits(body.consumed))
      }
      setReady(true)
    } catch {
      setError('核对请求恢复失败，请保留此页面')
    }
  }, [key])
  const cancel = async () => {
    if (!busy && !pending && (!reason || (await confirmAction('放弃未保存的核对？')))) close()
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (running.current || !ready || conflict) return
    let consumed: string | undefined
    if (!pending && needsAmount && outcome === 'settled') {
      try {
        consumed = parseCredits(settlement)
        if (
          (!metered && consumed === '0') ||
          (debitsBalance && BigInt(consumed) > BigInt(charge.amount ?? '0'))
        )
          throw new Error('结算金额超出可扣范围')
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '结算金额无效')
        return
      }
    }
    const body: CreditReconcileInput = pending ?? {
      requestId: crypto.randomUUID(),
      version: charge.version,
      outcome,
      reason: reason.trim(),
      ...(consumed === undefined ? {} : { consumed }),
    }
    running.current = true
    setBusy(true)
    setError('')
    try {
      sessionStorage.setItem(key, JSON.stringify(body))
      setPending(body)
      await reconcileCreditExecution(charge.id, body)
      sessionStorage.removeItem(key)
      setPending(null)
      await saved()
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '核对失败')
      if (cause instanceof APIError && [400, 409, 422].includes(cause.status)) {
        sessionStorage.removeItem(key)
        setPending(null)
        if (cause.status === 409) setConflict(true)
      }
    } finally {
      setBusy(false)
      running.current = false
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) cancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (busy || pending) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (busy || pending) event.preventDefault()
          }}
          className={cn(Dialog.centeredContentClassName, 'overflow-y-auto p-4 sm:p-6')}
        >
          <div className="-mx-4 -mt-4 mb-4 flex min-h-14 items-center justify-between border-b border-admin-line px-4 sm:-mx-6 sm:-mt-6 sm:px-6">
            <Dialog.Title className="font-semibold">核对执行结果</Dialog.Title>
            <IconButton aria-label="关闭核对" disabled={busy || !!pending} onClick={cancel}>
              <X />
            </IconButton>
          </div>
          <form
            className="grid gap-4 [&>button]:justify-self-end"
            method="post"
            onSubmit={(event) => void submit(event)}
          >
            <FormError>{journal.error || error}</FormError>
            {journal.legacyId && (
              <>
                <span role="alert">旧版核对请求待确认 · {journal.legacyId}</span>
                <Button
                  type="button"
                  onClick={async () => {
                    try {
                      await saved()
                      if (journal.acknowledge()) close()
                    } catch (cause) {
                      setError(cause instanceof Error ? cause.message : '载入失败')
                    }
                  }}
                >
                  已核对流水，清除旧记录
                </Button>
              </>
            )}
            <fieldset disabled={busy || !!pending || conflict || !ready} className="grid gap-5">
              <label className="grid gap-2">
                确认结果
                <Select
                  value={outcome}
                  onValueChange={(value) => setOutcome(value as 'settled' | 'released')}
                >
                  <SelectTrigger aria-label="确认结果">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="settled">
                      {debitsBalance ? '确认扣除积分' : '确认执行完成'}
                    </SelectItem>
                    <SelectItem value="released">确认未计费</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              {needsAmount && outcome === 'settled' && (
                <label className="grid gap-2">
                  {debitsBalance ? '扣除积分' : '试算积分'}
                  <Input
                    inputMode="decimal"
                    name="consumed"
                    required
                    value={settlement}
                    onChange={(event) => setSettlement(event.target.value)}
                  />
                </label>
              )}
              <label className="grid gap-2">
                依据
                <Input
                  required
                  maxLength={200}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            </fieldset>
            {conflict ? (
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  try {
                    await saved()
                    close()
                  } catch (cause) {
                    setError(cause instanceof Error ? cause.message : '载入失败')
                  }
                }}
              >
                重新载入
              </Button>
            ) : (
              <Button type="submit" disabled={busy || !ready}>
                {pending ? '重试原请求' : '保存核对'}
              </Button>
            )}
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function CreditExecutions({
  userId,
  scopeId,
  admin,
  active,
  onAudit,
}: {
  onAudit?: (id: string) => void
  userId: string
  scopeId: string
  admin: boolean
  active: boolean
}) {
  const [filter, setFilter] = useState(admin && !scopeId ? 'uncertain' : '')
  const [minutes, setMinutes] = useState('')
  const [owner, setOwner] = useState('')
  const [batchIDs, setBatchIDs] = useState<string[]>([])
  const [batch, setBatch] = useState<CreditExecution[]>([])
  const [review, setReview] = useState<CreditExecution | null>(null)
  const [selected, setSelected] = useState<CreditExecution | null>(null)
  const cache = useQueryClient()
  const query = useInfiniteQuery({
    queryKey: ['credit-executions', userId, scopeId, admin, filter, minutes, owner],
    queryFn: ({ pageParam, signal }) =>
      listCreditExecutions(
        scopeId,
        filter,
        pageParam,
        admin,
        signal,
        admin ? { minutes, owner } : undefined,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: active,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: active ? 10000 : false,
  })
  const overdue = query.data?.pages[0]?.overdueCount ?? 0
  const rows = query.data?.pages.flatMap((page) => page.items) ?? []
  const statusLabels = admin ? adminExecutionStates : executionStates
  const batchChoices = rows.filter(
    (row) => batchIDs.includes(row.id) && row.state === 'uncertain' && !row.isBudget,
  )
  async function refresh() {
    await Promise.all(
      ['credits', 'credit-statements', 'agent-budget'].map((key) =>
        cache.invalidateQueries({ queryKey: [key] }),
      ),
    )
    const result = await query.refetch()
    if (result.isError) throw result.error
  }
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Select
          value={filter || 'all'}
          onValueChange={(value) => setFilter(value === 'all' ? '' : value)}
        >
          <SelectTrigger aria-label="计费状态" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            {Object.entries(statusLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
            <SelectItem value="unpriced">待定价</SelectItem>
          </SelectContent>
        </Select>
        {admin && (
          <>
            <Select
              value={minutes || 'all'}
              onValueChange={(v) => {
                setMinutes(v === 'all' ? '' : v)
                if (v !== 'all') setFilter('')
              }}
            >
              <SelectTrigger aria-label="冻结时长" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部时长</SelectItem>
                {[
                  [1, '1 分钟'],
                  [60, '1 小时'],
                  [360, '6 小时'],
                  [1440, '24 小时'],
                  [4320, '3 天'],
                  [10080, '7 天'],
                ].map(([value, label]) => (
                  <SelectItem key={value} value={String(value)}>
                    冻结 ≥ {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={owner || 'all'} onValueChange={(v) => setOwner(v === 'all' ? '' : v)}>
              <SelectTrigger aria-label="处理人" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部处理人</SelectItem>
                <SelectItem value="mine">我跟进的</SelectItem>
                <SelectItem value="unassigned">未跟进</SelectItem>
              </SelectContent>
            </Select>
            {overdue > 0 && (
              <div role="status">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setMinutes('1440')
                    setOwner('')
                    setFilter('')
                  }}
                >
                  冻结超 24 小时 · {overdue}
                </Button>
              </div>
            )}
          </>
        )}
        {admin && (
          <Button
            variant="secondary"
            disabled={!batchChoices.length || query.isError || query.isFetching}
            onClick={() => setBatch(batchChoices)}
          >
            批量核对 {batchChoices.length || ''}
          </Button>
        )}
        <Button variant="ghost" disabled={query.isFetching} onClick={() => void query.refetch()}>
          重新载入
        </Button>
      </div>
      <FormError>{query.error?.message}</FormError>
      {query.isPending && <p role="status">正在载入…</p>}
      {query.isSuccess && !rows.length && (
        <p className="py-6 text-sm text-muted-foreground">
          {admin || filter ? '没有符合当前筛选条件的订单' : walletCopy.none}
        </p>
      )}
      {!admin ? (
        <UserOrders items={rows} />
      ) : (
        rows.length > 0 && (
          <CreditTableSurface admin={admin} label="生成计费">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead>
                <tr className="border-b border-line text-muted-foreground">
                  {admin && !scopeId && <th className="py-3 font-normal">积分账户</th>}
                  {admin && <th className="px-4 py-3 font-normal">冻结时长 / 处理人</th>}
                  <th className="py-3 font-normal">模型</th>
                  {admin && <th className="px-4 py-3 font-normal">实际线路</th>}
                  <th className="px-4 py-3 font-normal">动作</th>
                  {!admin && <th className="px-4 py-3 font-normal">模式</th>}
                  <th className="px-4 py-3 font-normal">{admin ? '预占积分' : '预占'}</th>
                  <th className="px-4 py-3 font-normal">{admin ? '积分结果' : '结算'}</th>
                  {admin && (
                    <>
                      <th className="px-4 py-3 font-normal">预估成本</th>
                      <th className="px-4 py-3 font-normal">上游账单</th>
                      <th className="px-4 py-3 font-normal">Token（输入 / 输出 / 命中）</th>
                    </>
                  )}
                  <th className="px-4 py-3 font-normal">状态</th>
                  <th className="px-4 py-3 font-normal">时间</th>
                  {admin && (
                    <th className="py-3 font-normal">
                      <span className="sr-only">核对</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((charge) => (
                  <tr key={charge.id} className="border-b border-line">
                    {admin && !scopeId && (
                      <td className="max-w-48 truncate py-3" title={charge.scopeId}>
                        {charge.scopeId}
                      </td>
                    )}
                    {admin && (
                      <td className="px-4 py-3">
                        {charge.details?.map((child) => (
                          <div key={child.id}>
                            <Button size="sm" variant="outline" onClick={() => setSelected(child)}>
                              核对推理 · {child.modelName}
                            </Button>
                            <div className="max-w-64 text-xs wrap-anywhere whitespace-normal">
                              {child.reason} · {child.businessId}
                            </div>
                          </div>
                        ))}
                        {charge.heldMinutes !== undefined && (
                          <div className={charge.heldMinutes >= 1440 ? 'font-semibold' : ''}>
                            {Math.floor(charge.heldMinutes / 60)} 小时 {charge.heldMinutes % 60}{' '}
                            分钟
                          </div>
                        )}
                        {charge.reviews?.length ? (
                          <details>
                            <summary className="cursor-pointer">
                              {charge.reviews[0].actorId} · {charge.reviews.length} 条
                            </summary>
                            <ol className="mt-2 grid w-72 gap-2 break-words whitespace-normal">
                              {charge.reviews.map((r, i) => (
                                <li key={i}>
                                  {new Date(r.createdAt).toLocaleString()} · {r.actorId} ·{' '}
                                  {statusLabels[r.state]}
                                  <div>{r.evidence}</div>
                                </li>
                              ))}
                            </ol>
                          </details>
                        ) : (
                          '—'
                        )}
                        {(charge.state === 'uncertain' ||
                          charge.state === 'reserved' ||
                          (!charge.isBudget && ['settled', 'released'].includes(charge.state))) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={query.isError || query.isFetching}
                            onClick={() => setReview(charge)}
                          >
                            {['settled', 'released'].includes(charge.state) ? '成本核对' : '跟进'}
                          </Button>
                        )}
                      </td>
                    )}
                    <td className="py-3">
                      {admin && onAudit ? (
                        <Button variant="ghost" size="sm" onClick={() => onAudit(charge.id)}>
                          {charge.modelName || '订单溯源'}
                        </Button>
                      ) : (
                        charge.modelName || '—'
                      )}
                    </td>
                    {admin && (
                      <td className="px-4 py-3">
                        {charge.channelName || charge.channelModelId || '—'}
                        {!!charge.attempts?.length && (
                          <details>
                            <summary className="min-h-8 cursor-pointer py-1">
                              {charge.attempts.length} 次派发
                            </summary>
                            <ol>
                              {charge.attempts.map((item) => (
                                <li key={item.attempt} className="py-1">
                                  {item.attempt} · {item.channelModelId} ·{' '}
                                  {attemptStates[item.status] ?? item.status}
                                  {item.reason && ' · ' + item.reason}
                                </li>
                              ))}
                            </ol>
                          </details>
                        )}
                        {charge.salesName && (
                          <div>
                            {charge.salesName} v{charge.salesVersion} ·{' '}
                            {(charge.salesMultiplier ?? 10000) / 10000}×
                            {charge.salesModelMultiplier
                              ? ` · ${charge.salesModelMultiplier / 10000}×`
                              : null}
                            {charge.salesEffectiveBps && charge.salesPlatformBps
                              ? ` · 平台 v${charge.salesPlatformVersion} ${charge.salesPlatformBps / 10000}× · 生效 ${charge.salesEffectiveBps / 10000}×`
                              : null}
                          </div>
                        )}
                        {charge.upstreamModel && (
                          <span className="block text-muted-foreground">
                            {charge.upstreamModel}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      {charge.isBudget
                        ? '推理预算'
                        : (executionActions[charge.action] ?? charge.action)}
                    </td>
                    {!admin && <td className="px-4 py-3">{billingModeLabels[charge.mode]}</td>}
                    <td className="px-4 py-3 tabular-nums">
                      {charge.payPerUse
                        ? '—'
                        : charge.amount === null
                          ? charge.mode === 'legacy_exempt' || charge.pricingStatus === 'metered'
                            ? '—'
                            : '待定价'
                          : formatCredits(charge.heldAmount ?? charge.amount)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {charge.consumed === null ? (
                        '—'
                      ) : (
                        <>
                          {admin && (charge.mode === 'enforced' ? '实扣 ' : '试算 ')}
                          {formatCredits(charge.consumed)}
                        </>
                      )}
                    </td>
                    {admin && (
                      <>
                        <td className="px-4 py-3 tabular-nums">
                          {charge.supplierEstimate
                            ? `${charge.supplierEstimate.currency} ${charge.supplierEstimate.amount}`
                            : '未知'}
                          {charge.costVersion && (
                            <div className="text-muted-foreground">
                              {charge.costSource === 'procurement' ? '采购' : '售价'} v
                              {charge.costVersion}
                            </div>
                          )}
                          {charge.estimatedMargin && (
                            <div>预估毛利 ¥{charge.estimatedMargin.profitCny}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {charge.supplierBill?.source === 'new_api_quota' ? (
                            <details>
                              <summary className="cursor-pointer">
                                {charge.supplierBill.amount} 网关额度
                              </summary>
                              <span className="text-muted-foreground select-all">
                                {charge.supplierBill.requestId}
                              </span>
                            </details>
                          ) : charge.supplierBill ? (
                            <>
                              {charge.supplierBill.currency} {charge.supplierBill.amount}
                              {charge.costDifference !== undefined && (
                                <div>回执减估算 ¥{charge.costDifference}</div>
                              )}
                              {charge.receiptMargin && (
                                <div>回执毛利 ¥{charge.receiptMargin.profitCny}</div>
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {charge.tokenUsage
                            ? [
                                charge.tokenUsage.input,
                                charge.tokenUsage.output,
                                charge.tokenUsage.cachedInput,
                              ]
                                .map((count) => count?.toLocaleString() ?? '—')
                                .join(' / ')
                            : '—'}
                        </td>
                      </>
                    )}
                    <td className="px-4 py-3">
                      {charge.payPerUse && charge.state === 'reserved'
                        ? walletCopy.inProgress
                        : statusLabels[charge.state]}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {new Date(charge.createdAt).toLocaleString()}
                    </td>
                    {admin && (
                      <td className="py-3">
                        {charge.state === 'uncertain' && !charge.isBudget && (
                          <Button
                            variant="ghost"
                            disabled={query.isError || query.isFetching}
                            onClick={() => setSelected(charge)}
                          >
                            核对
                          </Button>
                        )}
                        {charge.state === 'uncertain' && !charge.isBudget && (
                          <Checkbox
                            className="mx-2 min-h-8 min-w-8 justify-center"
                            aria-label={`选择订单 ${charge.id}`}
                            checked={batchIDs.includes(charge.id)}
                            disabled={
                              query.isError ||
                              (!batchIDs.includes(charge.id) && batchIDs.length >= 100)
                            }
                            onCheckedChange={(checked) => {
                              setBatchIDs(
                                checked
                                  ? [...batchIDs, charge.id]
                                  : batchIDs.filter((id) => id !== charge.id),
                              )
                            }}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </CreditTableSurface>
        )
      )}
      {query.hasNextPage && (
        <Button
          className="mt-4"
          variant="ghost"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          更多
        </Button>
      )}
      {batch.length > 0 && (
        <ReconcileBatchDialog
          charges={batch}
          close={() => setBatch([])}
          saved={async () => {
            setBatchIDs([])
            await refresh()
          }}
        />
      )}
      {review && <ReviewDialog charge={review} close={() => setReview(null)} saved={refresh} />}
      {selected && (
        <ReconcileDialog
          key={selected.id}
          charge={selected}
          actor={userId}
          close={() => setSelected(null)}
          saved={refresh}
        />
      )}
    </>
  )
}
