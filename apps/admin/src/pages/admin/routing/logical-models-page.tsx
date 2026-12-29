import { AdminOverview } from '../components/overview'
import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { StatusBadge } from '@/pages/admin/components/status-badge'
import { offerMessages as messages } from '@/i18n/messages/channel-offers'
import { creditPriceStatus } from '@/pages/admin/pricing/utils/credit-price-status'
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers, Network, Pause, Pencil, Plus, Trash2, Waypoints } from 'lucide-react'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { useCreditPrices, usePricingPolicy } from '@/pages/admin/pricing/hooks/use-credit-prices'
import { AdminActions } from '@/pages/admin/components/actions-menu'
import { PriceEditor } from '@/pages/admin/pricing/components/credit-prices/credit-price-editor'
import {
  AdminRefresh,
  AdminSearch,
  AdminTablePanel,
  AdminToolbar,
} from '@/pages/admin/components/list-layout'
import { LogicalModelEditor } from './components/logical-model-editor'
import { LogicalModelSimulation } from './components/logical-model-simulation'
import { ModelKindFilter } from '@/pages/admin/model-management/components/directory/model-kind-filter'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import { Pagination } from '@/pages/admin/components/pagination'
import {
  archiveLogicalModel,
  pauseLogicalModel,
  listLogicalModels,
  saveLogicalModel,
} from './services/logical-models'
import type { LogicalModel } from './types'

export function LogicalModelsPage({ userId }: { userId: string }) {
  const client = useQueryClient()
  const confirm = useAppConfirmation()
  const query = useQuery({
    queryKey: ['logical-models', userId],
    queryFn: ({ signal }) => listLogicalModels(signal),
    retry: false,
  })
  const prices = useCreditPrices(userId)
  const policy = usePricingPolicy()
  const [keyword, setKeyword] = useState('')
  const [kind, setKind] = useState<string>()
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<LogicalModel | 'new' | null>(null)
  const [simulating, setSimulating] = useState<LogicalModel | null>(null)
  const [pricing, setPricing] = useState<CreditPriceModel | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const priceById = new Map(prices.data?.items.map((item) => [item.model.id, item]))
  const channels = new Map([...priceById].filter(([, item]) => item.provider !== 'logical'))
  const models = query.data?.models ?? []
  const routes = models.flatMap((row) => row.routes)
  const rows = models.filter(
    (row) =>
      (!kind || row.model.kind === kind) &&
      row.name.toLowerCase().includes(keyword.trim().toLowerCase()),
  )
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / 20) - 1))
  const readError = query.error ?? prices.error ?? policy.error
  const writable =
    !!query.data && !!prices.data && !readError && !busy && !query.isFetching && !prices.isFetching

  async function refresh() {
    setError('')
    const [models, catalog, settings] = await Promise.all([
      query.refetch(),
      prices.refetch(),
      policy.refetch(),
    ])
    const failure = models.error ?? catalog.error ?? settings.error
    if (failure) throw failure
    return { models: models.data?.models ?? [], prices: catalog.data?.items ?? [] }
  }
  function reload() {
    void refresh().catch((cause: Error) => setError(cause.message))
  }
  async function mutate(work: () => Promise<unknown>) {
    if (!writable || submitting.current) throw new Error('请重新加载后再保存')
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      await work()
      await Promise.all(
        ['logical-models', 'admin-credit-prices', 'model-usage', 'published-models'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      )
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  async function withdraw(model: LogicalModel, pause = false) {
    const label = pause ? '停用' : '归档'
    if (
      !(await confirm({
        title: `${label}「${model.name}」？`,
        confirmLabel: label,
        cancelLabel: '取消',
        destructive: true,
      }))
    )
      return
    try {
      await mutate(() => (pause ? pauseLogicalModel(model) : archiveLogicalModel(model)))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `${label}失败`)
      await query.refetch()
    }
  }
  return (
    <>
      <AdminHeading title={messages.routing} summary={messages.routingInfo}>
        <AdminRefresh disabled={busy || query.isFetching || prices.isFetching} onClick={reload} />
        <PrimaryButton disabled={!writable || !channels.size} onClick={() => setEditing('new')}>
          <Plus className="size-3.5" />
          新增前台模型
        </PrimaryButton>
      </AdminHeading>
      {query.data && (
        <AdminOverview
          items={[
            { label: w.allModels, value: models.length, icon: Layers },
            { label: w.routeCount, value: routes.length, icon: Network },
            {
              label: w.liveRoutes,
              value: routes.filter((route) => route.enabled).length,
              icon: Waypoints,
            },
          ]}
        />
      )}
      <AdminToolbar className="justify-between">
        <ModelKindFilter
          value={kind}
          onChange={(value) => {
            setKind(value)
            setPage(0)
          }}
        />
        <AdminSearch
          value={keyword}
          aria-label="搜索前台模型"
          placeholder="模型名称"
          onChange={(event) => {
            setKeyword(event.target.value)
            setPage(0)
          }}
        />
      </AdminToolbar>
      <AdminError error={readError?.message ?? error} retry={reload} />
      <AdminTablePanel
        label="前台模型"
        loading={query.isPending}
        empty={!rows.length && !query.isError}
        icon={Network}
        footer={<Pagination page={currentPage} total={rows.length} onChange={setPage} />}
      >
        <Table className="admin-stacked-table">
          <TableHeader className="max-md:sr-only">
            <tr>
              <TableHead>模型</TableHead>
              <TableHead>{messages.supplyRoutes}</TableHead>
              <TableHead>售价</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {rows.slice(currentPage * 20, currentPage * 20 + 20).map((row) => {
              const price = priceById.get(row.id)
              return (
                <tr key={row.id}>
                  <TableRowHeader>
                    <span className="flex items-center gap-2">
                      <ModelIcon className="size-5" model={row.model} />
                      <button
                        type="button"
                        className="hover:text-admin-emphasis min-w-0 text-start"
                        aria-label={`编辑 ${row.name}`}
                        disabled={!writable}
                        onClick={() => setEditing(row)}
                      >
                        <span className="block max-w-[min(16rem,44vw)] truncate" title={row.name}>
                          {row.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {flow.kinds[row.model.kind]}
                        </span>
                      </button>
                    </span>
                  </TableRowHeader>
                  <TableCell className="wrap-anywhere whitespace-normal max-md:col-span-2 md:max-w-72">
                    <details>
                      <summary className="cursor-pointer py-2">
                        <span className="md:hidden">{messages.supplyRoutes}</span>
                        {row.routes.filter((r) => r.enabled).length} / {row.routes.length}
                      </summary>
                      {row.routes.map((route) => {
                        const channel = channels.get(route.channelModelId)
                        return (
                          <div key={route.channelModelId} className="py-1">
                            {channel
                              ? `${channel.connectionName} · ${channel.model.name}`
                              : route.channelModelId}
                            {row.pricePolicy === 'channel' && channel && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={!writable || !policy.data}
                                onClick={() => setPricing(channel)}
                              >
                                {creditPriceStatus(channel)}
                              </Button>
                            )}
                          </div>
                        )
                      })}
                    </details>
                  </TableCell>
                  <TableCell className="max-md:self-center">
                    {row.pricePolicy === 'channel' ? (
                      '沿用渠道售价'
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="-ml-2"
                        disabled={!writable || !price || !policy.data}
                        onClick={() => price && setPricing(price)}
                      >
                        统一售价 · {price ? creditPriceStatus(price) : '不可用'}
                      </Button>
                    )}
                  </TableCell>
                  <TableCell className="max-md:col-start-2 max-md:row-start-1 max-md:text-right">
                    <StatusBadge tone={row.enabled ? 'success' : 'neutral'}>
                      {row.enabled ? '已启用' : '已停用'}
                    </StatusBadge>
                    {row.availabilityError && (
                      <div className="max-w-64 break-words whitespace-normal text-error max-md:max-w-28">
                        {row.availabilityError}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="max-md:col-start-2 max-md:self-center">
                    <div className="flex justify-end gap-1">
                      <AdminActions
                        label={`${row.name} 更多操作`}
                        disabled={!writable}
                        actions={[
                          { label: flow.edit, icon: Pencil, onSelect: () => setEditing(row) },
                          {
                            label: '模拟选路',
                            icon: Waypoints,
                            onSelect: () => setSimulating(row),
                          },
                          ...(row.enabled
                            ? [
                                {
                                  label: '停用',
                                  icon: Pause,
                                  onSelect: () => void withdraw(row, true),
                                },
                              ]
                            : []),
                          {
                            label: '归档',
                            icon: Trash2,
                            destructive: true,
                            onSelect: () => void withdraw(row),
                          },
                        ]}
                      />
                    </div>
                  </TableCell>
                </tr>
              )
            })}
          </TableBody>
        </Table>
      </AdminTablePanel>
      {editing && (
        <LogicalModelEditor
          key={editing === 'new' ? 'new' : editing.id + ':' + editing.version}
          model={editing === 'new' ? undefined : editing}
          channels={channels}
          busy={busy}
          writable={writable}
          close={() => setEditing(null)}
          save={async (input) => {
            await mutate(() => saveLogicalModel(editing === 'new' ? undefined : editing.id, input))
            setEditing(null)
          }}
          reload={async () => {
            const fresh = await refresh()
            const row = fresh.models.find((item) => editing !== 'new' && item.id === editing.id)
            if (!row) throw new Error('模型已归档或不存在')
            setEditing(row)
          }}
        />
      )}
      {simulating && (
        <LogicalModelSimulation
          model={simulating}
          prices={priceById}
          close={() => setSimulating(null)}
        />
      )}
      {pricing && policy.data && (
        <PriceEditor
          key={
            pricing.model.id +
            ':' +
            pricing.version +
            ':' +
            pricing.model.revision +
            ':' +
            policy.data.version
          }
          item={pricing}
          policy={policy.data}
          readFailed={!!readError}
          close={() => setPricing(null)}
          saved={async () => {
            setPricing(null)
            await Promise.all([query.refetch(), prices.refetch()])
          }}
          reload={async () => {
            const fresh = await refresh()
            const row = fresh.prices.find((item) => item.model.id === pricing.model.id)
            if (!row) throw new Error('模型不存在')
            setPricing(row)
          }}
        />
      )}
    </>
  )
}
