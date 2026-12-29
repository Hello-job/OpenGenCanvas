import { useQueryClient } from '@tanstack/react-query'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { groupModelsByChannel } from '../../utils/workspace'
import { ModelTraffic } from './model-traffic'
import { SegmentedFilter } from '@/pages/admin/components/segmented-filter'
import { StatusBadge } from '@/pages/admin/components/status-badge'
import { ProcurementEditor, procurementLabel } from '../procurement/procurement-editor'
import { missingCost } from '../../utils/procurement'
import { useRouteHealth } from '../../hooks/use-route-health'
import { AdminToolbar, AdminSearch, AdminTablePanel } from '@/pages/admin/components/list-layout'
import { kindOptionIcon } from '@/pages/admin/components/option-icons'
import { useState } from 'react'
import { getRouteApi } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  Boxes,
  Clapperboard,
  Cpu,
  Image as ImageIcon,
  Pencil,
  Play,
  X,
  Power,
  Trash2,
  Tags,
} from 'lucide-react'
import { FormSelect as Select } from '@/components/ui/form-select'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableCell,
  TableRowHeader,
} from '@/components/ui/table'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import type { useModelAdmin } from '../../hooks/use-model-admin'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import {
  archiveModel,
  archiveModelBatch,
  saveChannelModelOrder,
  saveModel,
  setModelTags,
} from '../../services/model-admin'
import { ModelTags } from './model-tags'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { useGatewayCatalog } from '../../hooks/use-gateway-catalog'
import { ModelTrial } from '@/pages/admin/model-trials/components/model-trial'
import { ModelUsage } from './model-usage'
import type { GatewayItem } from '@/pages/admin/metering/types'
import { ModelEditor } from './model-editor'
import { AdminActions } from '@/pages/admin/components/actions-menu'
import { AdminError } from '@/pages/admin/components/request-error'
import { Pagination } from '@/pages/admin/components/pagination'
import type { Connection, Published, ModelAdminScope } from '../../types'

export function ModelList({
  admin,
  connection: channel,
  addTo,
  modelId,
  clearModel,
  closeNew,
}: {
  admin: ReturnType<typeof useModelAdmin>
  connection?: Connection
  addTo?: string
  modelId?: string
  clearModel: () => void
  closeNew?: () => void
}) {
  const { query, mutate, busy } = admin
  const writable = admin.writable
  const { user } = getRouteApi('/_admin').useRouteContext()
  const health = useRouteHealth(user.id)
  const confirm = useAppConfirmation()
  const client = useQueryClient()
  const catalog = useGatewayCatalog(user.id)
  const [trial, setTrial] = useState<{
    model: Published
    provider: Connection
    price: GatewayItem
  }>()
  const [costEditing, setCostEditing] = useState<GatewayItem>()
  const [tagEditor, setTagEditor] = useState<Published>()
  const [choosing, setChoosing] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [localEditing, setEditing] = useState<Published | null>(null)
  const openNew = !!addTo
  const editing = openNew ? 'new' : localEditing
  const editorConnection = query.data?.connections?.find(
    (row) => row.id === (editing === 'new' ? addTo : editing?.connectionId),
  )
  function closeEditor() {
    if (openNew) closeNew?.()
    setEditing(null)
  }
  type Filters = { kind?: string; status?: 'enabled' | 'disabled' | 'draft'; page?: number }
  const [filters, setFilters] = useState<Filters>({})
  const [searchText, setSearchText] = useState('')
  const change = (patch: Filters) => setFilters((previous) => ({ ...previous, ...patch }))
  const data = query.data
  function modelScope(row: Published): ModelAdminScope {
    return row.templateId === 'openai-compatible:chat' ? 'agent' : 'media'
  }
  const connections = new Map(data?.connections?.map((c) => [c.id, c]))
  const models = (data?.models ?? []).filter(
    (row) => connections.has(row.connectionId) && (!channel || row.connectionId === channel.id),
  )
  const orders = groupModelsByChannel(models)
  const peak = models.reduce(
    (max, row) => Math.max(max, health.data?.get(row.id)?.requests24h ?? 0),
    1,
  )
  const presets = data?.connectionPresets ?? []
  const available = data?.templates ?? []
  const templates = new Map(available.map((template) => [template.id, template]))
  const gatewayByModel = new Map(catalog.data?.items.map((item) => [item.model.id, item]))
  function statusOf(model: Published) {
    if (model.enabled) return 'enabled'
    if (catalog.isSuccess && !gatewayByModel.get(model.id)?.procurement) return 'draft'
    return 'disabled'
  }
  const matching = models.filter((model) => {
    const template = templates.get(model.templateId) ?? model.boundTemplate
    return (
      (!modelId || model.id === modelId) &&
      [model.name, model.upstreamModel, template?.name, ...(model.tags ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(searchText.trim().toLowerCase()) &&
      (!filters.kind ||
        (template?.kind ?? gatewayByModel.get(model.id)?.model.kind) === filters.kind)
    )
  })
  const statuses = [
    { value: 'all', label: flow.all, count: matching.length },
    {
      value: 'enabled',
      label: flow.statusEnabled,
      count: matching.filter((row) => row.enabled).length,
    },
    {
      value: 'draft',
      label: flow.draftStatus,
      count: matching.filter((row) => statusOf(row) === 'draft').length,
    },
    {
      value: 'disabled',
      label: flow.statusDisabled,
      count: matching.filter((row) => statusOf(row) === 'disabled').length,
    },
  ] as const
  const rows = matching.filter((row) => !filters.status || statusOf(row) === filters.status)
  const currentPage = Math.min(filters.page ?? 0, Math.max(0, Math.ceil(rows.length / 20) - 1))
  async function removeModel(model: Published) {
    if (
      !(await confirm({
        title: `删除模型「${model.name}」？`,
        description: model.affectedModels?.length
          ? '受影响的前台模型　' + model.affectedModels.join('、')
          : '已生成的任务与记录会保留。',
        confirmLabel: '删除模型',
        cancelLabel: '取消',
        destructive: true,
      }))
    )
      return
    try {
      await mutate(() => archiveModel(model))
    } catch {
      await query.refetch()
    }
  }
  async function removeBatch() {
    const chosen = rows.filter((row) => selected.includes(row.id) && row.canArchive)
    if (!chosen.length || chosen.length > 100) return
    const dependencies = [...new Set(chosen.flatMap((row) => row.affectedModels ?? []))]
    const description = dependencies.length
      ? '受影响的前台模型　' + dependencies.join('、')
      : undefined
    if (
      !(await confirm({
        title: `归档 ${chosen.length} 个模型？`,
        description,
        confirmLabel: '归档',
        cancelLabel: '取消',
        destructive: true,
      }))
    )
      return
    try {
      await mutate(() => archiveModelBatch(chosen))
      setSelected([])
      setChoosing(false)
    } catch {
      await query.refetch()
      setSelected([])
    }
  }
  function move(row: Published, direction: number) {
    // Sorting always submits the complete server order, including filtered-out models.
    const items = [...(orders.get(row.connectionId) ?? [])]
    const index = items.findIndex((model) => model.id === row.id)
    if (index < 0 || index + direction < 0 || index + direction >= items.length) return
    ;[items[index], items[index + direction]] = [items[index + direction], items[index]]
    void mutate(() => saveChannelModelOrder(row.connectionId, items)).catch(() => query.refetch())
  }
  return (
    <>
      {catalog.isError && (
        <AdminError error={catalog.error.message} retry={() => void catalog.refetch()} />
      )}
      {!models.length && !query.isPending ? (
        <p className="border-t border-admin-line py-6 text-sm text-muted-foreground">
          {flow.noModels}
        </p>
      ) : (
        <>
          <AdminToolbar>
            <SegmentedFilter
              label={flow.modelStatus}
              options={statuses}
              value={filters.status ?? 'all'}
              onChange={(status) =>
                change({ status: status === 'all' ? undefined : status, page: undefined })
              }
            />
            {modelId && (
              <Button
                size="sm"
                variant="ghost"
                className="text-admin-emphasis"
                onClick={clearModel}
              >
                {flow.clearModel}
                <X className="size-3.5" />
              </Button>
            )}
            <div className="ms-auto flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
              <Button
                variant="secondary"
                size="sm"
                disabled={!writable}
                onClick={() => {
                  setSelected([])
                  setChoosing(!choosing)
                }}
              >
                {choosing ? '取消选择' : '批量归档'}
              </Button>
              {choosing && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!writable || !rows.some((row) => selected.includes(row.id))}
                  onClick={() => void removeBatch()}
                >
                  归档所选
                </Button>
              )}
              <AdminSearch
                aria-label="搜索模型"
                placeholder="搜索模型名称"
                value={searchText}
                onChange={(event) => {
                  setSearchText(event.target.value)
                  change({ page: undefined })
                }}
              />
              <Select
                aria-label={flow.filterKind}
                renderOptionIcon={kindOptionIcon}
                value={filters.kind ?? ''}
                onValueChange={(kind) => change({ kind: kind || undefined, page: undefined })}
              >
                <option value="">{flow.type}</option>
                {Object.entries(flow.kinds).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
          </AdminToolbar>
          <AdminTablePanel
            label="模型列表"
            loading={query.isPending}
            empty={!rows.length}
            icon={Boxes}
            footer={
              <Pagination
                page={currentPage}
                total={rows.length}
                onChange={(page) => change({ page: page || undefined })}
              />
            }
          >
            <Table>
              <TableHeader>
                <tr>
                  {choosing && <TableHead>选择</TableHead>}
                  <TableHead>模型名称</TableHead>
                  {!channel && <TableHead className="max-sm:hidden">{flow.channel}</TableHead>}
                  <TableHead className="max-sm:hidden">{flow.type}</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>{flow.requests}</TableHead>
                  <TableHead>{flow.successRate}</TableHead>
                  <TableHead>{flow.cost}</TableHead>
                  <TableHead className="w-24 text-right">操作</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {rows.slice(currentPage * 20, currentPage * 20 + 20).map((model) => {
                  const template = templates.get(model.templateId) ?? model.boundTemplate
                  const price = gatewayByModel.get(model.id)
                  const kind = template?.kind ?? price?.model.kind
                  const unsupported = template
                    ? template.kind !== 'chat' && !template.canGenerate
                    : !model.customMedia && !price?.enabled
                  const connection = connections.get(model.connectionId)
                  if (!connection) return null
                  const order = orders.get(connection.id) ?? []
                  const blocker = !connection.enabled
                    ? '连接停用'
                    : unsupported
                      ? template?.unavailableReason || '协议待适配'
                      : ''
                  const incomplete =
                    kind === 'chat' &&
                    (!model.chatConfig?.contextWindow ||
                      !model.chatConfig?.maxOutputTokens ||
                      !model.chatConfig?.capabilitySource?.trim())
                  const TypeIcon =
                    kind === 'image'
                      ? ImageIcon
                      : kind === 'video'
                        ? Clapperboard
                        : kind === 'audio'
                          ? AudioLines
                          : Cpu
                  const index = order.findIndex((item) => item.id === model.id)
                  return (
                    <tr key={model.id}>
                      {choosing && (
                        <TableCell>
                          <Checkbox
                            aria-label={`选择 ${model.name}`}
                            checked={selected.includes(model.id)}
                            disabled={
                              !writable ||
                              !model.canArchive ||
                              (selected.length >= 100 && !selected.includes(model.id))
                            }
                            onCheckedChange={(checked) =>
                              setSelected((previous) =>
                                checked
                                  ? [...previous, model.id]
                                  : previous.filter((id) => id !== model.id),
                              )
                            }
                          />
                        </TableCell>
                      )}
                      <TableRowHeader>
                        <span className="flex min-w-0 items-center gap-3 font-medium">
                          <ModelIcon
                            className="size-[22px]"
                            model={
                              template?.kind === 'chat'
                                ? { kind, upstreamModel: model.upstreamModel, name: model.name }
                                : (template ?? model)
                            }
                          />
                          <button
                            type="button"
                            disabled={!writable || (!model.enabled && catalog.isPending)}
                            onClick={() => setEditing(model)}
                            className="hover:text-admin-emphasis block max-w-[min(14rem,39vw)] truncate text-left max-sm:max-w-[32vw]"
                            title={model.name}
                          >
                            {model.name}
                            <span className="block truncate text-[11px] font-normal text-muted-foreground sm:hidden">
                              {[!channel && connection.name, kind && flow.kinds[kind]]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                            {model.upstreamModel && model.name !== model.upstreamModel && (
                              <span className="hidden truncate text-[11px] font-normal text-muted-foreground sm:block">
                                {model.upstreamModel}
                              </span>
                            )}
                          </button>
                        </span>
                        {!!model.tags?.length && (
                          <div className="mt-0.5 flex max-w-[min(14rem,38vw)] flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                            {model.tags.map((tag) => (
                              <span key={tag}>{tag}</span>
                            ))}
                          </div>
                        )}
                      </TableRowHeader>
                      {!channel && (
                        <TableCell className="max-sm:hidden">
                          <span className="block max-w-32 truncate" title={connection.name}>
                            {connection.name}
                          </span>
                        </TableCell>
                      )}
                      <TableCell className="max-sm:hidden">
                        <span className="flex items-center gap-2">
                          {kind && <TypeIcon className="size-3.5" aria-hidden />}
                          {kind ? flow.kinds[kind] : '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          tone={
                            model.enabled
                              ? 'success'
                              : statusOf(model) === 'draft'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {model.enabled
                            ? flow.statusEnabled
                            : statusOf(model) === 'draft'
                              ? flow.draftStatus
                              : flow.statusDisabled}
                        </StatusBadge>
                        {(blocker || incomplete) && (
                          <small title={blocker || '启用配置未完成'}>
                            {blocker || '启用配置未完成'}
                          </small>
                        )}
                      </TableCell>
                      <ModelTraffic health={health} id={model.id} name={model.name} peak={peak} />
                      <TableCell>
                        {price && !catalog.isError ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={flow.cost + ' ' + model.name}
                            disabled={!writable || catalog.isFetching}
                            onClick={() => setCostEditing(price)}
                          >
                            {missingCost(price) && !price.procurement?.tiers.length
                              ? flow.setCost
                              : procurementLabel(price)}
                          </Button>
                        ) : catalog.isError ? (
                          '读取失败'
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <ModelUsage scope={modelScope(model)} model={model} />
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`编辑 ${model.name}`}
                            disabled={!writable || (!model.enabled && catalog.isPending)}
                            onClick={() => setEditing(model)}
                          >
                            <Pencil className="size-3.5" aria-hidden />
                          </Button>
                          <AdminActions
                            label={`${model.name} 更多操作`}
                            disabled={!writable}
                            actions={[
                              {
                                label: '试运行',
                                icon: Play,
                                disabled: !price || catalog.isError,
                                onSelect: () => {
                                  if (price) setTrial({ model, provider: connection, price })
                                },
                              },
                              {
                                label: model.enabled ? flow.disable : flow.enable,
                                icon: Power,
                                disabled: !model.enabled && (!!blocker || incomplete),
                                onSelect: async () => {
                                  if (
                                    model.affectedModels?.length &&
                                    !(await confirm({
                                      title: model.enabled ? '停用模型？' : '启用模型？',
                                      description:
                                        '受影响的前台模型　' + model.affectedModels.join('、'),
                                      confirmLabel: model.enabled ? '停用' : '启用',
                                      cancelLabel: '取消',
                                    }))
                                  )
                                    return
                                  void mutate(() =>
                                    saveModel(model, {
                                      name: model.name,
                                      connectionId: model.connectionId,
                                      templateId: model.templateId,
                                      enabled: !model.enabled,
                                      version: model.version,
                                    }),
                                  ).catch(() => {})
                                },
                              },
                              {
                                label: '上移',
                                icon: ArrowUp,
                                disabled: index <= 0,
                                onSelect: () => move(model, -1),
                              },
                              {
                                label: '下移',
                                icon: ArrowDown,
                                disabled: index === order.length - 1,
                                onSelect: () => move(model, 1),
                              },
                              {
                                label: '展示设置',
                                icon: Tags,
                                onSelect: () => setTagEditor(model),
                              },
                              {
                                label: '删除模型',
                                icon: Trash2,
                                destructive: true,
                                disabled: !model.canArchive,
                                onSelect: () => void removeModel(model),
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
        </>
      )}
      {tagEditor && (
        <ModelTags
          key={tagEditor.id}
          row={tagEditor}
          busy={busy}
          close={() => setTagEditor(undefined)}
          save={async (tags, icon, description) => {
            try {
              await mutate(() => setModelTags(tagEditor, tags, icon, description), {
                editorHandlesError: true,
              })
              setTagEditor(undefined)
            } catch (cause) {
              await query.refetch()
              throw cause
            }
          }}
        />
      )}
      {editing !== null && data && editorConnection && (
        <ModelEditor
          key={editing === 'new' ? 'new' : `${editing.id}:${editing.version}`}
          model={editing === 'new' ? undefined : editing}
          connection={editorConnection}
          templates={available}
          presets={presets}
          connections={data.connections}
          publishedModels={data.models}
          busy={busy}
          writable={writable}
          close={closeEditor}
          reload={async () => {
            const result = await query.refetch()
            if (!result.isSuccess) throw new Error('重新载入失败')
            const row = result.data.models.find(
              (item) => item.id === (editing === 'new' ? '' : editing.id),
            )
            if (!row) throw new Error('模型不存在')
            setEditing(row)
          }}
          save={async (body) => {
            const saved = await mutate(
              () => saveModel(editing === 'new' ? undefined : editing, body),
              {
                editorHandlesError: true,
              },
            )
            closeEditor()
            if (body.enabled && editing === 'new') {
              const latest = await catalog.refetch()
              const item = latest.data?.items.find((row) => row.model.id === saved.id)
              if (item && !latest.isError) setCostEditing(item)
            }
          }}
        />
      )}
      {trial && <ModelTrial actor={user.id} {...trial} close={() => setTrial(undefined)} />}
      {costEditing && (
        <ProcurementEditor
          key={[
            costEditing.model.id,
            costEditing.procurement?.version,
            costEditing.model.revision,
          ].join(':')}
          item={costEditing}
          readFailed={catalog.isError}
          close={() => setCostEditing(undefined)}
          reload={async () => {
            const result = await catalog.refetch()
            if (result.error) throw result.error
            const next = result.data?.items.find((row) => row.model.id === costEditing.model.id)
            if (!next) throw new Error('模型不存在')
            setCostEditing(next)
          }}
          saved={async () => {
            await Promise.all([
              client.invalidateQueries({ queryKey: ['admin-credit-prices', user.id] }),
              catalog.refetch(),
            ])
            setCostEditing(undefined)
          }}
        />
      )}
    </>
  )
}
