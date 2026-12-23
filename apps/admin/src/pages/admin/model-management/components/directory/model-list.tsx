import { useQueryClient } from '@tanstack/react-query'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { ChannelDiscovery } from '../channels/channel-discovery'
import { ProcurementEditor, procurementLabel } from '../procurement/procurement-editor'
import { missingCost } from '../../utils/procurement'
import { useRouteHealth } from '../../hooks/use-route-health'
import { RouteHealth } from '../channels/route-health'
import { AdminToolbar, AdminSearch, AdminTablePanel } from '@/pages/admin/components/list-layout'
import { statusOptionIcon } from '@/pages/admin/components/option-icons'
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
  Plus,
  Power,
  Trash2,
  Tags,
} from 'lucide-react'
import { FormSelect as Select } from '@/components/ui/form-select'
import { PrimaryButton } from '@openmera/ui/components/ui/button'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableCell,
  TableRowHeader,
} from '@/components/ui/table'
import { ModelIcon } from '@openmera/ui/components/icons/model-icon'
import type { useModelAdmin } from '../../hooks/use-model-admin'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import {
  archiveModel,
  archiveModelBatch,
  saveChannelModelOrder,
  saveModel,
  setModelTags,
} from '../../services/model-admin'
import { ModelTags } from './model-tags'
import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { useGatewayCatalog } from '../../hooks/use-gateway-catalog'
import { ModelTrial } from '@/pages/admin/model-trials/components/model-trial'
import { ModelUsage } from './model-usage'
import type { GatewayItem } from '@/pages/admin/metering/types'
import { ModelKindFilter } from './model-kind-filter'
import { ModelEditor } from './model-editor'
import { AdminActions } from '@/pages/admin/components/actions-menu'
import { AdminError } from '@/pages/admin/components/request-error'
import { Pagination } from '@/pages/admin/components/pagination'
import type { Connection, Published, ModelAdminScope } from '../../types'

export function ModelList({
  admin,
  connection,
  openNew,
  closeNew,
}: {
  admin: ReturnType<typeof useModelAdmin>
  connection: Connection
  openNew?: boolean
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
  const [localEditing, setEditing] = useState<Published | 'new' | null>(null)
  const editing = openNew ? 'new' : localEditing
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
  const order = (data?.models ?? []).filter((item) => item.connectionId === connection.id)
  const presets = data?.connectionPresets ?? []
  const available = data?.templates ?? []
  const templates = new Map(available.map((template) => [template.id, template]))
  const gatewayByModel = new Map(catalog.data?.items.map((item) => [item.model.id, item]))
  const rows = order.filter((model) => {
    const template = templates.get(model.templateId) ?? model.boundTemplate
    return (
      `${model.name} ${model.upstreamModel ?? ''} ${template?.name ?? ''} ${model.tags?.join(' ') ?? ''}`
        .toLowerCase()
        .includes(searchText.trim().toLowerCase()) &&
      (!filters.kind ||
        (template?.kind ?? gatewayByModel.get(model.id)?.model.kind) === filters.kind) &&
      (!filters.status ||
        (filters.status === 'draft'
          ? !model.enabled && !gatewayByModel.get(model.id)?.procurement
          : model.enabled === (filters.status === 'enabled')))
    )
  })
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
    const items = [...order]
    const index = items.findIndex((model) => model.id === row.id)
    if (index < 0 || index + direction < 0 || index + direction >= items.length) return
    ;[items[index], items[index + direction]] = [items[index + direction], items[index]]
    void mutate(() => saveChannelModelOrder(connection.id, items)).catch(() => query.refetch())
  }
  const addButton = (
    <PrimaryButton
      type="button"
      disabled={!writable || !data?.connections.length}
      onClick={() => setEditing('new')}
    >
      <Plus className="size-3.5" aria-hidden />
      添加模型
    </PrimaryButton>
  )
  return (
    <>
      <header className="mb-5 flex min-h-10 flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium">模型</h2>
        <div className="flex flex-wrap items-center gap-2">
          {['openai-compatible', 'apimart', 'gemini'].includes(connection.provider) && (
            <ChannelDiscovery
              key={connection.id + ':' + connection.version}
              connection={connection}
              admin={admin}
            />
          )}
          {addButton}
        </div>
      </header>
      {catalog.isError && (
        <AdminError error={catalog.error.message} retry={() => void catalog.refetch()} />
      )}
      {!order.length && !query.isPending ? (
        <p className="border-t border-admin-line py-6 text-sm text-muted-foreground">
          {flow.noModels}
        </p>
      ) : (
        <>
          <ModelKindFilter
            value={filters.kind}
            allLabel="全部"
            onChange={(kind) => change({ kind, page: undefined })}
          />
          <AdminToolbar>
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
              aria-label="筛选模型状态"
              renderOptionIcon={statusOptionIcon}
              className="h-9 px-2.5 py-2 text-sm"
              value={filters.status ?? ''}
              onValueChange={(status) =>
                change({
                  status:
                    status === 'enabled' || status === 'disabled' || status === 'draft'
                      ? status
                      : undefined,
                  page: undefined,
                })
              }
            >
              <option value="">全部状态</option>
              <option value="draft">{flow.draft}</option>
              <option value="enabled">已启用</option>
              <option value="disabled">已停用</option>
            </Select>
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
                  <TableHead>类型</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>近 7 天调度</TableHead>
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
                            model={
                              template?.kind === 'chat'
                                ? { kind, upstreamModel: model.upstreamModel, name: model.name }
                                : (template ?? model)
                            }
                          />
                          <span className="max-w-[min(16rem,40vw)] truncate" title={model.name}>
                            {model.name}
                          </span>
                        </span>
                        {!!model.tags?.length && (
                          <div className="mt-1 flex gap-1.5 text-muted-foreground">
                            {model.tags.map((tag) => (
                              <span key={tag}>{tag}</span>
                            ))}
                          </div>
                        )}
                      </TableRowHeader>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          {kind && <TypeIcon className="size-3.5" aria-hidden />}
                          {kind
                            ? { image: '图片', video: '视频', audio: '音频', chat: '推理' }[kind]
                            : '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        {model.enabled ? flow.statusEnabled : flow.statusDisabled}
                        {(blocker || incomplete) && (
                          <small title={blocker || '启用配置未完成'}>
                            {blocker || '启用配置未完成'}
                          </small>
                        )}
                      </TableCell>
                      <TableCell>
                        <RouteHealth health={health} id={model.id} />
                      </TableCell>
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
      {editing !== null && data && (
        <ModelEditor
          key={editing === 'new' ? 'new' : `${editing.id}:${editing.version}`}
          model={editing === 'new' ? undefined : editing}
          connection={connection}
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
