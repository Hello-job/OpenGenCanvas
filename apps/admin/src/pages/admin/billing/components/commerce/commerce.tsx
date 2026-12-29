import { AdminActions } from '@/pages/admin/components/actions-menu'
import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { Download, FileSpreadsheet } from 'lucide-react'
import {
  AdminRefresh,
  AdminSearch,
  AdminTablePanel,
  AdminToolbar,
} from '@/pages/admin/components/list-layout'
import { StatusBadge } from '@/pages/admin/components/status-badge'
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  commerce,
  paymentLabels,
  yuan,
  type PaymentOrder,
  type Settings,
  type Report,
} from '@opengencanvas/client/services/api/commerce'
import { formatCredits, parseCredits } from '@opengencanvas/client/lib/credits/amount'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input, Textarea } from '@/components/ui/beui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Table, TableBody, TableCell, TableHead, TableHeader } from '@/components/ui/table'
import { AdminError } from '@/pages/admin/components/request-error'
import {
  EditorDialog,
  EditorBody,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'
import { Pagination } from '@/pages/admin/components/pagination'
import { PaymentSettings } from './commerce-settings'
import { FormSelect } from '@/components/ui/form-select'
import { OrderHistory, ReportDetails } from './commerce-review'

async function download(kind: Parameters<typeof commerce.export>[0], filter: string) {
  const data = await commerce.export(kind, filter)
  const url = URL.createObjectURL(new Blob(['\uFEFF', data], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'commerce-' + kind + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const tabs = { batches: '兑换批次', orders: '充值订单', codes: '兑换码', reports: '支付对账' }
function Grid({
  label,
  labels,
  rows,
}: {
  label: string
  labels: string[]
  rows: { id: string; cells: ReactNode[] }[]
}) {
  return (
    <AdminTablePanel label={label} empty={!rows.length}>
      <Table>
        <TableHeader>
          <tr>
            {labels.map((l) => (
              <TableHead key={l}>{l}</TableHead>
            ))}
          </tr>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <tr key={r.id}>
              {r.cells.map((cell, i) => (
                <TableCell key={labels[i]}>{cell}</TableCell>
              ))}
            </tr>
          ))}
        </TableBody>
      </Table>
    </AdminTablePanel>
  )
}
export function CommerceAdmin({ userId }: { userId: string }) {
  const [tab, setTab] = useState<keyof typeof tabs>('orders')
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('')
  const [batch, setBatch] = useState('')
  const [status, setStatus] = useState('any')
  const [history, setHistory] = useState<PaymentOrder | null>(null)
  const [day, setDay] = useState('')
  const [editing, setEditing] = useState<Settings | null>(null)
  const [refund, setRefund] = useState<PaymentOrder | null>(null)
  const [reason, setReason] = useState('')
  const [issue, setIssue] = useState(false)
  const [credits, setCredits] = useState('')
  const [count, setCount] = useState('1')
  const [expires, setExpires] = useState('')
  const [codes, setCodes] = useState<string[]>([])
  const [details, setDetails] = useState<Report | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirm = useAppConfirmation()
  const settings = useQuery({
    queryKey: ['payment-settings', userId],
    queryFn: commerce.settings,
    retry: false,
  })
  const q = useQuery({
    queryKey: ['payment-list', userId, tab, page, filter, batch, status],
    retry: false,
    queryFn: async () => {
      switch (tab) {
        case 'orders':
          return { tab, rows: await commerce.orders(page * 20, filter) }
        case 'batches':
          return { tab, rows: await commerce.batches(page * 20) }
        case 'codes':
          return {
            tab,
            rows: await commerce.codes(page * 20, batch, status === 'any' ? '' : status),
          }
        case 'reports':
          return { tab, rows: await commerce.reports(page * 20) }
      }
    },
  })
  async function run(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败')
    } finally {
      await q.refetch()
      setBusy(false)
    }
  }
  function closeIssue() {
    setIssue(false)
    setCodes([])
    setError('')
    setCredits('')
    setCount('1')
    setExpires('')
  }
  function closeRefund() {
    setRefund(null)
    setReason('')
  }
  const data = q.data
  return (
    <>
      <AdminToolbar className="admin-subtoolbar">
        <div className="admin-segments">
          {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => (
            <Button
              key={k}
              variant="ghost"
              size="sm"
              aria-pressed={tab === k}
              disabled={busy}
              onClick={() => {
                setTab(k)
                setPage(0)
                setError('')
              }}
            >
              {tabs[k]}
            </Button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={busy || !settings.data || settings.isError || settings.isFetching}
          onClick={() => setEditing(settings.data!)}
        >
          充值设置
        </Button>
        <AdminRefresh
          disabled={busy || q.isFetching}
          onClick={() => {
            void q.refetch()
            void settings.refetch()
          }}
        />
      </AdminToolbar>
      <AdminError
        error={q.error?.message || settings.error?.message || ''}
        retry={() => {
          void q.refetch()
          void settings.refetch()
        }}
      />
      {!details && !history && !refund && !issue && <FormError>{error}</FormError>}
      {tab !== 'batches' && (
        <AdminToolbar>
          {tab === 'orders' && (
            <AdminSearch
              aria-label="订单筛选"
              placeholder="订单号、交易号或状态代码"
              value={filter}
              onChange={(e) => {
                setPage(0)
                setFilter(e.target.value)
              }}
            />
          )}
          {(tab === 'orders' || tab === 'reports') && (
            <div className="ms-auto">
              <AdminActions
                triggerIcon={Download}
                label={w.exportData}
                disabled={busy || q.isError || q.isFetching}
                actions={(tab === 'orders'
                  ? (['orders', 'refunds'] as const)
                  : (['reports', 'differences'] as const)
                ).map((k) => ({
                  label: w.exports[k],
                  icon: FileSpreadsheet,
                  onSelect: () => void run(() => download(k, filter)),
                }))}
              />
            </div>
          )}
          {tab === 'codes' && (
            <div className="flex flex-wrap items-center gap-2">
              <AdminSearch
                aria-label="兑换批次筛选"
                placeholder="批次编号"
                value={batch}
                onChange={(e) => {
                  setPage(0)
                  setBatch(e.target.value)
                }}
              />
              <FormSelect
                aria-label="兑换状态"
                value={status}
                onValueChange={(v) => {
                  setPage(0)
                  setStatus(v)
                }}
              >
                <option value="any">全部状态</option>
                <option value="available">可用</option>
                <option value="used">已兑换</option>
                <option value="expired">已过期</option>
                <option value="disabled">已停用</option>
              </FormSelect>
              <Button
                disabled={busy || q.isError}
                onClick={() => {
                  setError('')
                  setIssue(true)
                }}
              >
                生成兑换码
              </Button>
            </div>
          )}
          {tab === 'reports' && (
            <div className="order-first flex flex-wrap gap-2">
              <Input
                wrapperClassName="w-fit"
                type="date"
                aria-label="对账日期"
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
              <Button
                disabled={busy || !day || q.isError}
                onClick={() =>
                  void run(async () => {
                    await commerce.reconcile(day)
                    setPage(0)
                  })
                }
              >
                拉取账单
              </Button>
            </div>
          )}
        </AdminToolbar>
      )}
      {q.isPending && (
        <AdminTablePanel label={tabs[tab]} loading>
          {null}
        </AdminTablePanel>
      )}
      {data?.tab === 'orders' && (
        <Grid
          label={tabs[data.tab]}
          labels={[
            '订单 / 钱包',
            '渠道 / 交易号',
            '商品',
            '金额',
            '积分',
            '状态',
            '创建时间',
            '操作',
          ]}
          rows={data.rows.map((o) => ({
            id: o.id,
            cells: [
              <>
                {o.id}
                <div>{o.scopeId}</div>
              </>,
              <>
                {paymentLabels[o.channel]}
                <div>{o.trade}</div>
              </>,
              o.name,
              yuan(o.amountFen),
              formatCredits(o.creditsMinor),
              <span key="state">
                {paymentLabels[o.status]}
                {o.checkFailed &&
                  ['pending', 'refunding', 'received'].includes(o.status) &&
                  ' · 待核查'}
              </span>,
              new Date(o.createdAt).toLocaleString(),
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || q.isError}
                  onClick={() => void run(() => commerce.query(o.id))}
                >
                  查单
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || q.isError}
                  onClick={() => {
                    setError('')
                    setHistory(o)
                  }}
                >
                  处理记录
                </Button>
                {o.status === 'pending' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy || q.isError}
                    onClick={() =>
                      void run(async () => {
                        if (await confirm('关闭这笔充值订单？')) await commerce.close(o.id)
                      })
                    }
                  >
                    关单
                  </Button>
                )}
                {['paid', 'received'].includes(o.status) && (
                  <Button
                    size="sm"
                    key="disable"
                    variant="ghost"
                    disabled={busy || q.isError}
                    onClick={() => {
                      setError('')
                      setRefund(o)
                    }}
                  >
                    退款
                  </Button>
                )}
              </>,
            ],
          }))}
        />
      )}
      {data?.tab === 'batches' && (
        <Grid
          label={tabs[data.tab]}
          labels={['批次', '生成时间', '总数', '可用', '已兑换', '已停用', '操作']}
          rows={data.rows.map((b) => ({
            id: b.id,
            cells: [
              b.id,
              new Date(b.createdAt).toLocaleString(),
              b.count,
              b.available,
              b.used,
              b.disabled,
              <div className="flex gap-1" key="buttons">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setBatch(b.id)
                    setStatus('any')
                    setPage(0)
                    setTab('codes')
                  }}
                >
                  查看
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || q.isError || !b.available}
                  onClick={() =>
                    void run(async () => {
                      if (await confirm('停用该批次剩余的 ' + b.available + ' 个兑换码？'))
                        await commerce.disableBatch(b.id)
                    })
                  }
                >
                  整批停用
                </Button>
              </div>,
            ],
          }))}
        />
      )}
      {data?.tab === 'codes' && (
        <Grid
          label={tabs[data.tab]}
          labels={['尾号', '积分', '批次', '有效期', '状态', '兑换人 / 时间', '操作']}
          rows={data.rows.map((c) => {
            const status = c.operationId
              ? '已兑换'
              : c.disabledBy
                ? '已停用'
                : c.expiresAt && Date.parse(c.expiresAt) <= q.dataUpdatedAt
                  ? '已过期'
                  : '可用'
            return {
              id: c.id,
              cells: [
                c.suffix,
                formatCredits(c.creditsMinor),
                c.batchId,
                c.expiresAt ? new Date(c.expiresAt).toLocaleString() : '长期',
                <StatusBadge
                  key="status"
                  tone={status === '可用' ? 'success' : status === '已兑换' ? 'info' : 'neutral'}
                >
                  {status}
                </StatusBadge>,
                c.redeemedBy && (
                  <div key="user">
                    {c.redeemedBy}
                    <div>{c.redeemedAt && new Date(c.redeemedAt).toLocaleString()}</div>
                  </div>
                ),
                status === '可用' && (
                  <Button
                    size="sm"
                    key="disable"
                    variant="ghost"
                    disabled={busy || q.isError}
                    onClick={() =>
                      void run(async () => {
                        if (await confirm('停用兑换码 …' + c.suffix + '？'))
                          await commerce.disable(c.id)
                      })
                    }
                  >
                    停用
                  </Button>
                ),
              ],
            }
          })}
        />
      )}
      {data?.tab === 'reports' && (
        <Grid
          label={tabs[data.tab]}
          labels={['账单日', '渠道', '商户', '支付', '退款', '核对结果', '核对时间', '差异']}
          rows={data.rows.map((r) => ({
            id: r.id,
            cells: [
              r.day,
              paymentLabels[r.channel],
              r.merchant,
              r.status === 'unavailable' ? '—' : yuan(r.paidFen),
              r.status === 'unavailable' ? '—' : yuan(r.refundedFen),
              paymentLabels[r.status],
              new Date(r.createdAt).toLocaleString(),
              (r.differences.length > 0 || !!r.repairs?.length) && (
                <Button
                  key="details"
                  variant="ghost"
                  onClick={() => {
                    setError('')
                    setDetails(r)
                  }}
                >
                  查看明细
                </Button>
              ),
            ],
          }))}
        />
      )}
      <Pagination
        page={page}
        hasNext={data?.rows.length === 20}
        disabled={busy || q.isFetching}
        onChange={setPage}
      />
      {editing && (
        <PaymentSettings
          initial={editing}
          close={() => {
            setEditing(null)
            void settings.refetch()
          }}
          saved={() => {
            setEditing(null)
            void settings.refetch()
          }}
        />
      )}
      {details && (
        <ReportDetails
          report={details}
          run={run}
          busy={busy}
          error={error}
          close={() => setDetails(null)}
        />
      )}
      {history && (
        <OrderHistory
          order={history}
          userId={userId}
          run={run}
          busy={busy}
          error={error}
          close={() => setHistory(null)}
        />
      )}
      {refund && (
        <EditorDialog
          title={'全额退款 ' + yuan(refund.amountFen)}
          dirty={!!reason}
          busy={busy}
          close={closeRefund}
          size="md"
        >
          <EditorBody className="space-y-3">
            <div>
              {refund.id} ·{' '}
              {refund.status === 'received'
                ? '未入账'
                : '扣回 ' + formatCredits(refund.creditsMinor) + ' 积分'}
            </div>
            <label>
              退款原因
              <Input
                disabled={busy}
                maxLength={80}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <FormError>{error}</FormError>
          </EditorBody>
          <EditorFooter>
            <EditorCancel disabled={busy} />
            <Button
              disabled={busy || !reason.trim()}
              onClick={() =>
                void run(async () => {
                  await commerce.refund(refund.id, {
                    requestId: crypto.randomUUID(),
                    reason,
                    uncredited: refund.status === 'received',
                  })
                  closeRefund()
                })
              }
            >
              确认原路退款
            </Button>
          </EditorFooter>
        </EditorDialog>
      )}
      {issue && (
        <EditorDialog
          title={codes.length ? '兑换码（仅显示一次）' : '生成兑换码'}
          dirty={!!credits || !!expires || count !== '1'}
          busy={busy}
          close={closeIssue}
          size="md"
        >
          <EditorBody className="grid gap-3">
            {codes.length ? (
              <Textarea
                readOnly
                className="min-h-48"
                aria-label="已生成兑换码"
                value={codes.join('\n')}
              />
            ) : (
              <>
                <label>
                  每码积分
                  <Input
                    disabled={busy}
                    value={credits}
                    onChange={(e) => setCredits(e.target.value)}
                  />
                </label>
                <label>
                  数量
                  <Input
                    disabled={busy}
                    type="number"
                    min={1}
                    max={200}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                  />
                </label>
                <label>
                  到期时间
                  <Input
                    disabled={busy}
                    type="datetime-local"
                    value={expires}
                    onChange={(e) => setExpires(e.target.value)}
                  />
                </label>
              </>
            )}
            <FormError>{error}</FormError>
          </EditorBody>
          <EditorFooter>
            {codes.length ? (
              <Button onClick={closeIssue}>已保存并关闭</Button>
            ) : (
              <>
                <EditorCancel disabled={busy} />
                <Button
                  disabled={busy || !credits}
                  onClick={() =>
                    void run(async () => {
                      setCodes(
                        await commerce.issue({
                          creditsMinor: parseCredits(credits),
                          count: Number(count),
                          ...(expires ? { expiresAt: new Date(expires).toISOString() } : {}),
                        }),
                      )
                      setBatch('')
                      setStatus('any')
                      setPage(0)
                    })
                  }
                >
                  生成
                </Button>
              </>
            )}
          </EditorFooter>
        </EditorDialog>
      )}
    </>
  )
}
