import {
  ListFilter,
  Search,
  ReceiptText,
  ShoppingBag,
  FileCheck,
  ArchiveRestore,
  UsersRound,
  CircleAlert,
} from 'lucide-react'
import { AdminActions } from '@/pages/admin/components/actions-menu'
import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { MediaTaskActions } from '../../../media-tasks/components/media-task-actions'
import { PurchaseIssueList } from './purchase-issue-list'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@opengencanvas/contracts'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import {
  audit,
  checkProviderLogs,
  history,
  providerLogStatusLabels,
  statement,
} from '../../services/accounting'
import { AdminError } from '@/pages/admin/components/request-error'
import { EditorDialog, EditorBody, EditorFooter } from '@/pages/admin/components/editor-dialog'
import { Pagination } from '@/pages/admin/components/pagination'
import { AdminToolbar } from '../../../components/list-layout'
import { Table, TableBody, TableCell, TableHead, TableHeader } from '@/components/ui/table'

type Schema = components['schemas']
function amount(v?: string | null) {
  return v == null ? '—' : formatCredits(v)
}
const date = (v: string) => new Date(v).toLocaleString()
export function SalesHistory() {
  const [open, setOpen] = useState(false)
  const [subject, setSubject] = useState('')
  const [page, setPage] = useState(0)
  const q = useQuery({
    queryKey: ['sales', 'history', subject, page],
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => history(subject, page, signal),
  })
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        变更历史
      </Button>
      {open && (
        <EditorDialog title="销售规则变更" close={() => setOpen(false)} dirty={false} busy={false}>
          <EditorBody>
            <Input
              aria-label="变更对象"
              placeholder="变更对象"
              value={subject}
              onChange={(e) => {
                setPage(0)
                setSubject(e.target.value.trim())
              }}
            />
            <AdminError error={q.error?.message ?? ''} retry={() => void q.refetch()} />
            {q.data?.slice(0, 20).map((x) => (
              <details key={x.id} className="border-b border-admin-line py-3 text-sm">
                <summary className="cursor-pointer break-all">
                  {date(x.createdAt)} · {x.subject} · {x.actorId}
                </summary>
                <pre className="mt-2 break-all whitespace-pre-wrap">
                  {x.revision == null ? '删除' : JSON.stringify(x.revision, null, 2)}
                </pre>
              </details>
            ))}
          </EditorBody>
          <EditorFooter>
            <Button disabled={!page || q.isFetching} onClick={() => setPage(page - 1)}>
              上一页
            </Button>
            <span>{page + 1}</span>
            <Button
              disabled={(q.data?.length ?? 0) <= 20 || q.isFetching}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </Button>
          </EditorFooter>
        </EditorDialog>
      )}
    </>
  )
}

function AuditDetail({ data }: { data: Schema['OrderAudit'] }) {
  const o = data.order
  return (
    <div className="admin-audit-details space-y-4 text-sm break-all">
      <div>
        {o.modelName} · {o.businessId} · {o.state} · 实扣 {amount(o.consumed)}
      </div>
      <div>
        原始回执{' '}
        {o.supplierBill
          ? o.supplierBill.currency + ' ' + (o.supplierBill.amount || o.supplierBill.credits)
          : '—'}
      </div>
      <Table>
        <TableHeader>
          <tr>
            {['派发', '渠道型号', '销售组', '报价或上限', '换线后', '差额'].map((k) => (
              <TableHead key={k}>{k}</TableHead>
            ))}
          </tr>
        </TableHeader>
        <TableBody>
          {data.steps.map((s) => (
            <tr key={s.attempt}>
              <TableCell>
                {s.attempt}
                <div>{date(s.at)}</div>
              </TableCell>
              <TableCell>
                {s.channel} {s.model}
                <div>{s.channelId}</div>
              </TableCell>
              <TableCell>
                {s.group ? s.group + ' v' + s.version : '—'}
                {s.effectiveBps ? <div>倍率 {s.effectiveBps / 10000}</div> : null}
                {s.platformVersion ? <div>平台 v{s.platformVersion}</div> : null}
              </TableCell>
              <TableCell>
                {amount(s.amount)}
                {s.priceId && (
                  <div>
                    价目 v{s.priceVersion} · {s.priceId}
                  </div>
                )}
              </TableCell>
              <TableCell>{amount(s.next)}</TableCell>
              <TableCell>
                {s.amount != null && s.next != null
                  ? formatCredits(String(BigInt(s.amount) - BigInt(s.next)))
                  : '—'}
              </TableCell>
            </tr>
          ))}
        </TableBody>
      </Table>
      {o.attempts?.map((x) => (
        <div key={x.attempt}>
          {x.attempt} · {x.status} · {x.upstreamRequestId} {x.reason}
        </div>
      ))}
      {data.evidence.map((x) => (
        <div className="border-t border-admin-line pt-2" key={x.id}>
          {date(x.createdAt)} · 第 {x.attempt} 次 · {x.confirmed ? '核定' : '补充回执'} ·{' '}
          {x.currency} {x.amount}
          <div>
            {x.evidence} {x.actorId}
          </div>
        </div>
      ))}
    </div>
  )
}
export function OrderLookup({ close, initial = '' }: { close: () => void; initial?: string }) {
  const [draft, setDraft] = useState(initial)
  const [key, setKey] = useState(initial)
  const q = useQuery({
    queryKey: ['order-audit', key],
    queryFn: ({ signal }) => audit(key, signal),
    enabled: !!key,
    retry: false,
    gcTime: 0,
  })
  const refresh = useMutation({
    mutationFn: (id: string) => checkProviderLogs([id]),
    onSuccess: () => q.refetch(),
  })
  const checked = refresh.data?.items.find((item) => item.id === q.data?.order.id)
  return (
    <EditorDialog title="订单溯源" dirty={false} busy={refresh.isPending} close={close}>
      <EditorBody>
        <form
          className="mb-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (draft.trim() === key) void q.refetch()
            else setKey(draft.trim())
          }}
        >
          <Input
            aria-label="计费或业务订单号"
            placeholder="计费或业务订单号"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" disabled={!draft.trim() || q.isFetching}>
            查询
          </Button>
        </form>
        <AdminError error={q.error?.message ?? ''} />
        {q.data && (
          <>
            <div className="mb-3 flex items-center gap-2">
              <Button
                disabled={refresh.isPending || q.isFetching || q.isError}
                onClick={() => {
                  if (q.data?.order.id) refresh.mutate(q.data.order.id)
                }}
              >
                补查原回执
              </Button>
              {checked && <span role="status">{providerLogStatusLabels[checked.status]}</span>}
            </div>
            <AdminError error={refresh.error?.message ?? ''} />
            <AuditDetail data={q.data} />
          </>
        )}
      </EditorBody>
    </EditorDialog>
  )
}

const blank = { order: '', attempt: 1, currency: 'CNY', amount: '', evidence: '' }
const header = 'order,attempt,channelId,requestId,currency,amount,evidence'
function Statement({ close }: { close: () => void }) {
  const cache = useQueryClient()
  const [line, setLine] = useState(blank)
  const [csv, setCSV] = useState('')
  const [fileError, setFileError] = useState('')
  const [reading, setReading] = useState(false)
  const [saved, setSaved] = useState(false)
  const q = useMutation({
    mutationFn: statement,
    retry: false,
    onSuccess: (_, input) => {
      if (input.preview) {
        setSaved(true)
        void cache.invalidateQueries({ queryKey: ['admin-credit-finance'] })
        void cache.invalidateQueries({ queryKey: ['order-audit'] })
      }
    },
  })
  const busy = q.isPending || reading
  const preview = q.data?.preview
  const reset = () => {
    setSaved(false)
    q.reset()
  }
  return (
    <EditorDialog
      title="核定供应商成本"
      dirty={!saved && (!!csv || line !== blank)}
      busy={busy}
      close={close}
    >
      <EditorBody>
        <fieldset disabled={busy} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <a
              className="underline"
              download="supplier.csv"
              href={'data:text/csv;charset=utf-8,' + encodeURIComponent(header + '\r\n')}
            >
              CSV 模板
            </a>
            <Input
              className="w-auto"
              type="file"
              accept=".csv"
              aria-label="导入供应商账单"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                reset()
                setCSV('')
                setFileError('')
                setReading(true)
                try {
                  if (file.size > 250000) throw new Error('文件超过 250 KB')
                  const value = await file.text()
                  if (!value.trim()) throw new Error('账单为空')
                  setCSV(value)
                } catch (err) {
                  setFileError(err instanceof Error ? err.message : '读取失败')
                } finally {
                  setReading(false)
                }
              }}
            />
            {csv && (
              <Button
                variant="ghost"
                onClick={() => {
                  reset()
                  setCSV('')
                }}
              >
                移除账单
              </Button>
            )}
          </div>
          {!csv && (
            <div className="grid gap-3 sm:grid-cols-2">
              {(['order', 'attempt', 'amount', 'evidence'] as const).map((k) => (
                <label key={k}>
                  {
                    {
                      order: '计费或业务订单号',
                      attempt: '派发序号',
                      amount: '本次派发总成本',
                      evidence: '凭证编号',
                    }[k]
                  }
                  <Input
                    value={line[k]}
                    type={k === 'attempt' ? 'number' : 'text'}
                    min={1}
                    onChange={(e) => {
                      reset()
                      setLine({
                        ...line,
                        [k]: k === 'attempt' ? Number(e.target.value) : e.target.value,
                      })
                    }}
                  />
                </label>
              ))}
              <FormSelect
                aria-label="成本币种"
                value={line.currency}
                onValueChange={(currency) => {
                  reset()
                  setLine({ ...line, currency })
                }}
              >
                <option value="CNY">人民币</option>
                <option value="USD">美元</option>
              </FormSelect>
            </div>
          )}
        </fieldset>
        <AdminError error={fileError || q.error?.message || ''} />
        {q.data && (
          <Table>
            <TableHeader>
              <tr>
                {['业务订单', '派发', '原金额', '核定金额', '凭证', '状态'].map((x) => (
                  <TableHead key={x}>{x}</TableHead>
                ))}
              </tr>
            </TableHeader>
            <TableBody>
              {q.data.matches.map((m) => (
                <tr key={m.chargeId + ':' + m.attempt}>
                  <TableCell>
                    {m.businessId}
                    <div>{m.channelId}</div>
                  </TableCell>
                  <TableCell>{m.attempt}</TableCell>
                  <TableCell>{m.previous || '—'}</TableCell>
                  <TableCell>
                    {m.currency} {m.amount}
                  </TableCell>
                  <TableCell>{m.evidence}</TableCell>
                  <TableCell>
                    {m.status === 'duplicate'
                      ? '已记录'
                      : m.status === 'saved'
                        ? '已保存'
                        : '待确认'}
                  </TableCell>
                </tr>
              ))}
            </TableBody>
          </Table>
        )}
      </EditorBody>
      <EditorFooter>
        <Button variant="ghost" disabled={busy} onClick={close}>
          关闭
        </Button>
        {!saved && (
          <Button
            disabled={
              busy || (!csv && (!line.order || !line.evidence || !line.amount || line.attempt < 1))
            }
            onClick={() => q.mutate({ ...(csv ? { csv } : { lines: [line] }), preview })}
          >
            {preview ? '确认核定' : '匹配预览'}
          </Button>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}

export function Accounting({ report }: { report?: Schema['CreditFinance'] }) {
  const [open, setOpen] = useState('')
  const [orderId, setOrderId] = useState('')
  const [page, setPage] = useState(0)
  const close = () => setOpen('')
  const rows = (open === '用户分析' ? report?.users : report?.failures) ?? []
  return (
    <>
      <AdminToolbar className="admin-subtoolbar mb-0">
        <AdminActions
          triggerIcon={ListFilter}
          label={w.auditTools}
          actions={[
            { label: '订单溯源', icon: Search },
            { label: '供应商账单', icon: ReceiptText },
            { label: '渠道采购', icon: ShoppingBag },
            { label: '采购凭证', icon: FileCheck },
            { label: '媒体恢复', icon: ArchiveRestore },
            { label: '用户分析', icon: UsersRound },
            { label: '失败分析', icon: CircleAlert },
          ].map((item) => ({
            ...item,
            onSelect: () => {
              setPage(0)
              setOrderId('')
              setOpen(item.label)
            },
          }))}
        />
        {report && (
          <span className="text-sm">
            当前全站排队 · 媒体 {report.queuedMedia} · Agent {report.queuedRuns}
            {report.oldestMinutes != null ? ' · 最久 ' + report.oldestMinutes + ' 分钟' : ''}
          </span>
        )}
      </AdminToolbar>
      {open === '订单溯源' && <OrderLookup initial={orderId} close={close} />}
      {open === '采购凭证' && (
        <PurchaseIssueList
          close={close}
          openOrder={(id) => {
            setOrderId(id)
            setOpen('订单溯源')
          }}
        />
      )}
      {open === '供应商账单' && <Statement close={close} />}
      {open === '媒体恢复' && (
        <EditorDialog title="媒体恢复" dirty={false} busy={false} close={close}>
          <EditorBody>
            <MediaTaskActions />
          </EditorBody>
        </EditorDialog>
      )}

      {open === '渠道采购' && (
        <EditorDialog title="渠道采购" dirty={false} busy={false} close={close}>
          <EditorBody>
            {report?.purchaseCoverage && (
              <div className="mb-3 flex flex-wrap gap-3">
                <span>有回执 {report.purchaseCoverage.confirmed}</span>
                <span>缺凭证 {report.purchaseCoverage.missing}</span>
                <span>金额冲突 {report.purchaseCoverage.disputed}</span>
                <span>未受理 {report.purchaseCoverage.rejected}</span>
              </div>
            )}
            <Table>
              <TableHeader>
                <tr>
                  {['实际渠道型号', '有回执或核定的次数', '单位', '合计'].map((k) => (
                    <TableHead key={k}>{k}</TableHead>
                  ))}
                </tr>
              </TableHeader>
              <TableBody>
                {report?.purchases.slice(page * 20, page * 20 + 20).map((x) => (
                  <tr key={x.channelId + x.currency}>
                    <TableCell>{x.channelId || '—'}</TableCell>
                    <TableCell>{x.attempts}</TableCell>
                    <TableCell>{x.currency}</TableCell>
                    <TableCell>{x.amount}</TableCell>
                  </tr>
                ))}
              </TableBody>
            </Table>
          </EditorBody>
          <EditorFooter>
            <Pagination page={page} total={report?.purchases.length ?? 0} onChange={setPage} />
          </EditorFooter>
        </EditorDialog>
      )}
      {open.endsWith('分析') && (
        <EditorDialog title={open} dirty={false} busy={false} close={close}>
          <EditorBody>
            <Table>
              <TableHeader>
                <tr>
                  {[
                    open === '用户分析' ? '用户' : '失败原因',
                    '已结算',
                    '失败',
                    '实扣积分',
                    '派发',
                    '输入 Token',
                    '输出 Token',
                    '缓存 Token',
                    '视频秒',
                  ].map((x) => (
                    <TableHead key={x}>{x}</TableHead>
                  ))}
                </tr>
              </TableHeader>
              <TableBody>
                {rows.slice(page * 20, page * 20 + 20).map((x) => (
                  <tr key={x.key}>
                    <TableCell>{x.key || '—'}</TableCell>
                    <TableCell>{x.settled}</TableCell>
                    <TableCell>{x.failed}</TableCell>
                    <TableCell>{amount(x.revenue)}</TableCell>
                    <TableCell>{x.requests}</TableCell>
                    <TableCell>{x.inputTokens}</TableCell>
                    <TableCell>{x.outputTokens}</TableCell>
                    <TableCell>{x.cachedTokens}</TableCell>
                    <TableCell>{x.videoMs / 1000}</TableCell>
                  </tr>
                ))}
              </TableBody>
            </Table>
          </EditorBody>
          <EditorFooter>
            <Pagination page={page} total={rows.length} onChange={setPage} />
          </EditorFooter>
        </EditorDialog>
      )}
    </>
  )
}
