import { OverviewFilter } from '../components/overview'
import { AdminActions } from '../components/actions-menu'
import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { StatusBadge } from '@/pages/admin/components/status-badge'
import { Link } from '@tanstack/react-router'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { listings as t } from '@/i18n/messages/listings'
import { estimatePlugins } from '@/i18n/messages/estimate-plugins'
import {
  EstimatePluginDialog,
  hasEstimatePluginEditor,
} from './components/estimate-plugins/estimate-plugin-dialog'
import { offerMessages as modes } from '@/i18n/messages/channel-offers'
import { usePlatformSetting } from '@/pages/admin/settings/hooks/use-platform-setting'
import { ListingEditor, PurchaseSummary } from './components/listings/listing-editor'
import {
  sharedChatRate,
  listingGroup,
  listingStatus,
  canConvert,
  currentPrice,
  listingChange,
} from './utils/listing'
import { newOffer } from './utils/listing-rules'
import { submitListings } from './services/listings'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { FormSelect } from '@/components/ui/form-select'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { gatewayPriceLabel } from './components/credit-prices/gateway-price-editor'
import {
  AdminToolbar,
  AdminSearch,
  AdminTablePanel,
  AdminRefresh,
} from '@/pages/admin/components/list-layout'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { useState } from 'react'
import { GlobalPricingDialog } from './components/credit-prices/global-pricing-dialog'
import { useCreditPrices, usePricingPolicy } from './hooks/use-credit-prices'
import { ModelKindFilter } from '@/pages/admin/model-management/components/directory/model-kind-filter'
import { PriceEditor } from './components/credit-prices/credit-price-editor'
import { priceScopeName } from '@/pages/admin/metering/components/price-rule-scope'
import { PriceRateSummary } from './components/supplier-pricing/supplier-rate-fields'
import { Pencil, Plug, ArrowDownFromLine, Wallet } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import { AdminError } from '@/pages/admin/components/request-error'
import { Pagination } from '@/pages/admin/components/pagination'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'

const pageSize = 8

export function CreditPricesAdmin({ userId }: { userId: string }) {
  const query = useCreditPrices(userId)
  const policy = usePricingPolicy()
  const [settings, setSettings] = useState(false)
  const [pluginModel, setPluginModel] = useState<CreditPriceModel>()
  const [editor, setEditor] = useState<CreditPriceModel[]>()
  const [tab, setTab] = useState<'all' | ReturnType<typeof listingGroup>>('all')
  const [checked, setChecked] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const confirm = useAppConfirmation()
  const billing = usePlatformSetting('runtime-policy')
  const mode = billing.data?.policy.creditBillingMode
  const busy =
    query.isFetching ||
    query.isError ||
    policy.isError ||
    policy.isFetching ||
    !policy.data ||
    saving
  async function refresh() {
    setEditor(undefined)
    setChecked([])
    setError('')
    await Promise.all([query.refetch(), policy.refetch()])
  }
  async function withdraw(item: CreditPriceModel) {
    if (
      busy ||
      !(await confirm({
        title: t.confirmWithdraw,
        description: item.model.name + ' · ' + item.connectionName + '。' + t.withdrawHint,
        confirmLabel: t.withdraw,
        cancelLabel: t.cancel,
        destructive: true,
      }))
    )
      return
    setSaving(true)
    try {
      await submitListings({ items: [listingChange(item, 'withdraw', 0, '', newOffer())] }, false)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.fail)
    } finally {
      setSaving(false)
    }
  }
  const [selected, setSelected] = useState<CreditPriceModel | null>(null)
  const [kind, setKind] = useState<CreditPriceModel['model']['kind']>()
  const [filter, setFilter] = useState('')
  const [connection, setConnection] = useState('*')
  const [page, setPage] = useState(0)
  const items = query.data?.items ?? []
  const sourceId = (item: CreditPriceModel) =>
    item.provider === 'logical' ? 'logical' : item.connectionId
  const connections = new Map(items.map((item) => [sourceId(item), item.connectionName]))
  const selectedConnection = connections.has(connection) ? connection : '*'
  const search = filter.trim().toLowerCase()
  const batch = items.filter(
    (item) =>
      item.enabled &&
      !item.listed &&
      item.provider !== 'logical' &&
      checked.includes(item.model.id),
  )
  const batchOK =
    batch.length > 0 &&
    batch.length <= 100 &&
    (batch.length === 1 || batch.every(canConvert) || batch.every(currentPrice))
  const matching = items.filter(
    (item) =>
      (!kind || item.model.kind === kind) &&
      (selectedConnection === '*' || sourceId(item) === selectedConnection) &&
      [item.model.name, item.upstreamModel, item.connectionName].some((value) =>
        value.toLowerCase().includes(search),
      ),
  )
  const counts = { live: 0, pending: 0, blocked: 0 }
  for (const item of matching) counts[listingGroup(item)]++
  const rows = tab === 'all' ? matching : matching.filter((item) => listingGroup(item) === tab)
  rows.sort(
    (a, b) =>
      a.model.name.localeCompare(b.model.name, 'zh-CN') ||
      (a.model.gatewayModelId ?? a.model.id).localeCompare(b.model.gatewayModelId ?? b.model.id) ||
      a.connectionName.localeCompare(b.connectionName, 'zh-CN') ||
      a.model.id.localeCompare(b.model.id),
  )
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1))
  async function reload() {
    const [result, currentPolicy] = await Promise.all([query.refetch(), policy.refetch()])
    if (currentPolicy.error) throw currentPolicy.error
    if (result.error) throw result.error
    const item = result.data?.items.find((i) => i.model.id === selected?.model.id)
    if (!item) throw new Error('模型不存在')
    setSelected(item)
  }
  return (
    <>
      <AdminHeading
        title={flow.prices}
        summary={
          <>
            <Link to="/settings/runtime-policy" className="text-xs text-soft hover:underline">
              {mode ? modes[mode] : modes.unavailable}
            </Link>{' '}
            ·{' '}
            <Link to="/providers" className="text-xs text-muted-foreground hover:underline">
              {t.goGateway}
            </Link>
          </>
        }
      >
        <AdminRefresh
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch()
            void policy.refetch()
          }}
        />

        <Button
          size="sm"
          variant="secondary"
          disabled={
            !policy.data || policy.isError || policy.isFetching || query.isError || !query.data
          }
          onClick={() => setSettings(true)}
        >
          {t.settings}
        </Button>

        {batch.length > 0 ? (
          <PrimaryButton disabled={busy || !batchOK} onClick={() => setEditor(batch)}>
            {t.batch} ({batch.length})
          </PrimaryButton>
        ) : (
          tab !== 'pending' && (
            <PrimaryButton
              onClick={() => {
                setTab('pending')
                setFilter('')
                setKind(undefined)
                setPage(0)
                setConnection('*')
              }}
            >
              {t.add}
            </PrimaryButton>
          )
        )}
      </AdminHeading>
      <OverviewFilter
        label={t.status}
        value={tab}
        onChange={(value) => {
          setTab(value)
          setPage(0)
          setChecked([])
        }}
        options={[
          { value: 'all', label: w.allModels, count: query.data ? matching.length : undefined },
          {
            value: 'live',
            label: w.listed,
            count: query.data ? counts.live : undefined,
          },
          {
            value: 'pending',
            label: t.ready,
            count: query.data ? counts.pending : undefined,
          },
          { value: 'blocked', label: t.blocked, count: query.data ? counts.blocked : undefined },
        ]}
      />
      <AdminToolbar className="justify-between">
        <ModelKindFilter
          value={kind}
          onChange={(next) => {
            setChecked([])
            setKind(next)
            setPage(0)
          }}
        />
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <AdminSearch
            aria-label="筛选模型"
            placeholder={t.filters}
            value={filter}
            onChange={(e) => {
              setChecked([])
              setFilter(e.target.value)
              setPage(0)
            }}
          />
          <FormSelect
            aria-label="筛选渠道"
            className="max-w-44"
            value={selectedConnection}
            onValueChange={(value) => {
              setChecked([])
              setConnection(value)
              setPage(0)
            }}
          >
            <option value="*">全部渠道</option>
            {Array.from(connections, ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </FormSelect>
        </div>
      </AdminToolbar>
      {batch.length > 0 && !batchOK && (
        <p className="mb-3 text-sm text-warning">{batch.length > 100 ? t.limit : t.noCost}</p>
      )}
      <AdminError
        error={error || query.error?.message || policy.error?.message || ''}
        retry={() => {
          void query.refetch()
          void policy.refetch()
        }}
      />
      <AdminTablePanel
        label="模型积分售价"
        loading={query.isPending}
        empty={!rows.length && !query.isError}
        icon={Wallet}
        footer={
          <Pagination
            pageSize={pageSize}
            page={currentPage}
            total={rows.length}
            onChange={setPage}
          />
        }
      >
        <Table className="admin-stacked-table admin-prices">
          <TableHeader className="max-md:sr-only">
            <tr>
              <TableHead>{t.item}</TableHead>

              <TableHead>{t.status}</TableHead>
              <TableHead>用户售价</TableHead>

              <TableHead>{t.cost}</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((item) => (
              <tr key={item.model.id}>
                <TableRowHeader>
                  <span className="flex min-w-0 items-center gap-2">
                    {item.enabled && !item.listed && item.provider !== 'logical' && (
                      <Checkbox
                        aria-label={t.choose + ' ' + item.model.name + ' ' + item.connectionName}
                        disabled={busy}
                        checked={checked.includes(item.model.id)}
                        onCheckedChange={(on) =>
                          setChecked((ids) =>
                            on ? [...ids, item.model.id] : ids.filter((id) => id !== item.model.id),
                          )
                        }
                      />
                    )}
                    <ModelIcon className="size-5" model={item.model} />
                    <span className="max-w-[min(14rem,40vw)] min-w-0">
                      <span className="block truncate" title={item.model.name}>
                        {item.model.name}
                      </span>
                      <span
                        className="block truncate text-xs text-muted-foreground"
                        title={item.connectionName}
                      >
                        {item.connectionName}
                      </span>
                    </span>
                  </span>
                </TableRowHeader>
                <TableCell className="max-md:col-start-2 max-md:row-start-1 max-md:text-right">
                  <StatusBadge
                    tone={
                      item.provider === 'logical'
                        ? 'accent'
                        : !item.enabled
                          ? 'neutral'
                          : !item.listed
                            ? 'info'
                            : currentPrice(item)
                              ? 'success'
                              : 'warning'
                    }
                  >
                    {listingStatus(item)}
                  </StatusBadge>
                </TableCell>
                <TableCell className="wrap-anywhere whitespace-normal max-md:col-span-2 max-md:flex max-md:items-baseline md:max-w-48 md:text-muted-foreground">
                  <span className="mr-2 shrink-0 text-muted-foreground md:hidden">{t.sale}</span>
                  {!item.price
                    ? '未配置'
                    : item.price.templateRevision !== item.model.revision
                      ? '参数已变化'
                      : (gatewayPriceLabel(item) ??
                        (item.price.rules.length === 1 ||
                        sharedChatRate(item.model.kind, item.price.rules) ? (
                          <PriceRateSummary rule={item.price.rules[0]} />
                        ) : (
                          <details>
                            <summary className="min-h-8 cursor-pointer">
                              {item.price.rules.length} 个价格档位
                            </summary>
                            <div className="grid gap-2">
                              {item.price.rules.map((rule, i) => (
                                <PriceRateSummary
                                  key={i}
                                  rule={rule}
                                  title={priceScopeName(
                                    { action: rule.action ?? 'generation', when: rule.when ?? {} },
                                    item.model,
                                  )}
                                />
                              ))}
                            </div>
                          </details>
                        )))}
                </TableCell>

                <TableCell className="wrap-anywhere whitespace-normal max-md:col-span-2 max-md:flex max-md:items-baseline md:max-w-48">
                  <span className="mr-2 shrink-0 text-muted-foreground md:hidden">{t.cost}</span>
                  {item.provider === 'logical' ? t.route : <PurchaseSummary item={item} />}
                </TableCell>
                <TableCell className="max-md:col-span-2">
                  <div className="flex items-center justify-end gap-1">
                    {item.provider !== 'logical' && item.enabled && (
                      <Button
                        variant={item.listed ? 'ghost' : 'secondary'}
                        size="sm"
                        disabled={busy}
                        onClick={() => setEditor([item])}
                      >
                        {item.listed ? t.change : t.publish}
                      </Button>
                    )}
                    <AdminActions
                      label={w.pricingActions(item.model.name, item.connectionName)}
                      actions={[
                        {
                          label: item.version
                            ? `${t.advanced} · ${w.revision} ${item.version}`
                            : t.advanced,
                          icon: Pencil,
                          disabled: busy,
                          onSelect: () => setSelected(item),
                        },
                        ...(item.estimatePlugin && hasEstimatePluginEditor(item.estimatePlugin.id)
                          ? [
                              {
                                label: item.estimatePlugin.enabled
                                  ? estimatePlugins.label
                                  : estimatePlugins.disabled,
                                icon: Plug,
                                disabled: query.isFetching || query.isError || saving,
                                onSelect: () => setPluginModel(item),
                              },
                            ]
                          : []),
                        ...(item.provider !== 'logical' && item.listed
                          ? [
                              {
                                label: t.withdraw,
                                icon: ArrowDownFromLine,
                                destructive: true,
                                disabled: busy,
                                onSelect: () => void withdraw(item),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </AdminTablePanel>
      {pluginModel?.estimatePlugin && (
        <EstimatePluginDialog
          item={pluginModel}
          initial={pluginModel.estimatePlugin}
          close={() => {
            setPluginModel(undefined)
            void query.refetch()
          }}
        />
      )}
      {settings && policy.data && (
        <GlobalPricingDialog
          initial={policy.data}
          models={items}
          close={() => {
            setSettings(false)
            void policy.refetch()
            void query.refetch()
          }}
          saved={async () => {
            setSettings(false)
            await Promise.all([policy.refetch(), query.refetch()])
          }}
        />
      )}
      {editor && policy.data && (
        <ListingEditor
          items={editor}
          policy={policy.data}
          close={() => setEditor(undefined)}
          saved={refresh}
        />
      )}
      {selected && policy.data && (
        <PriceEditor
          key={`${selected.model.id}:${selected.version}:${selected.model.revision}:${policy.data.version}`}
          item={selected}
          policy={policy.data}
          readFailed={query.isError || policy.isError}
          close={() => setSelected(null)}
          reload={reload}
          saved={async () => {
            setSelected(null)
            await query.refetch()
          }}
        />
      )}
    </>
  )
}
