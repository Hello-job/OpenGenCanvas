import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { useRouteHealth } from './hooks/use-route-health'
import { RouteHealth } from './components/channels/route-health'
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { flushSync } from 'react-dom'
import { getRouteApi, Link } from '@tanstack/react-router'
import {
  Copy,
  Download,
  Upload,
  ArrowDown,
  ArrowUp,
  Plus,
  Pencil,
  ChevronRight,
  Trash2,
} from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@openmera/ui/components/ui/button'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { ErrorToast, ToastProvider } from '@openmera/ui/components/ui/toast-provider'
import { FormSelect } from '@/components/ui/form-select'
import { useModelAdmin } from './hooks/use-model-admin'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import { AdminRefresh, AdminSearch } from '@/pages/admin/components/list-layout'
import { ConnectionEditor } from './components/providers/connection-editor'
import { ModelList } from './components/directory/model-list'
import { ChannelArchive } from './components/channels/channel-archive'
import { ChannelTransfer } from './components/channels/channel-transfer'
import { AdminActions } from '@/pages/admin/components/actions-menu'
import {
  deleteConnection,
  previewConnectionDeletion,
  saveConnection,
  saveConnectionOrder,
  testConnection,
} from './services/model-admin'
import { APIError } from '@openmera/client/services/api/auth'
import type { Connection } from './types'
import { connectionCheck } from './utils/workspace'
import type { ModelWorkspaceSearch, UpdateModelWorkspace } from './utils/workspace'

export function ChannelsPage({
  search,
  update,
}: {
  search: ModelWorkspaceSearch
  update: UpdateModelWorkspace
}) {
  const { user } = getRouteApi('/_admin').useRouteContext()
  const client = useQueryClient()
  const health = useRouteHealth(user.id)
  const admin = useModelAdmin()
  const confirm = useAppConfirmation()
  const deletionLock = useRef(false)
  const [deleting, setDeleting] = useState(false)
  const [deletionError, setDeletionError] = useState('')
  const [editing, setEditing] = useState<Connection | 'new' | null>(null)
  const [addTo, setAddTo] = useState<string>()
  const [archive, setArchive] = useState(false)
  const [transfer, setTransfer] = useState<string | null>(null)
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState('')
  const connections = admin.query.data?.connections ?? []
  const rows = connections.filter(
    (c) =>
      (c.name + ' ' + c.baseUrl).toLowerCase().includes(keyword.trim().toLowerCase()) &&
      (!status || c.enabled === (status === 'enabled')),
  )
  const selected = rows.find((row) => row.id === search.connection) ?? rows[0]
  const check = selected && connectionCheck(selected)
  const totals = new Map<string, number>()
  for (const model of admin.query.data?.models ?? []) {
    totals.set(model.connectionId, (totals.get(model.connectionId) ?? 0) + 1)
  }
  const busy = admin.busy
  const writable = admin.writable && !deleting
  const failed = admin.query.error
  const loading = admin.query.isPending
  const refresh = () =>
    Promise.all([
      admin.query.refetch(),
      health.refetch(),
      client.invalidateQueries({ queryKey: ['admin-credit-prices', user.id] }),
      client.invalidateQueries({ queryKey: ['admin-gateway-catalog', user.id] }),
    ])
  const selectedIndex = connections.findIndex((row) => row.id === selected?.id)
  function moveSelected(direction: number) {
    const target = selectedIndex + direction
    if (selectedIndex < 0 || target < 0 || target >= connections.length || !writable) return
    const before = connections.map((row) => row.id)
    const after = [...before]
    ;[after[selectedIndex], after[target]] = [after[target], after[selectedIndex]]
    void admin.mutate(() => saveConnectionOrder(before, after)).then(refresh, refresh)
  }
  async function removeConnection(connection: Connection) {
    if (!writable || deletionLock.current) return
    deletionLock.current = true
    setDeleting(true)
    setDeletionError('')
    try {
      const impact = await previewConnectionDeletion(connection.id)
      const affected = impact.affectedModels.slice(0, 8).join('、')
      const count = impact.affectedModels.length
      const scope = count > 8 ? `${affected}等 ${count} 个` : affected
      if (
        !(await confirm({
          title: `删除「${connection.name}」？`,
          description: `渠道和密钥将被删除，${impact.modelCount} 个渠道型号将移出目录。历史任务及订单保留。${scope ? `受影响的前台模型：${scope}。` : ''}`,
          confirmLabel: '删除渠道',
          cancelLabel: '取消',
          destructive: true,
        }))
      )
        return
      await admin.mutate(() => deleteConnection(connection.id, impact.preview), {
        editorHandlesError: true,
      })
      update({ connection: undefined })
      void refresh()
    } catch (cause) {
      if (cause instanceof APIError && cause.status === 409) {
        setDeletionError('渠道配置已变更，请刷新后重新确认删除')
      } else {
        setDeletionError(
          cause instanceof APIError && cause.status < 500
            ? cause.message
            : '删除结果待核对，请刷新渠道列表',
        )
      }
    } finally {
      deletionLock.current = false
      setDeleting(false)
    }
  }
  return (
    <ToastProvider modalErrors>
      <AdminHeading title={flow.gateway}>
        <Link to="/credit-prices" className="px-2 text-sm hover:underline">
          {flow.retail}
        </Link>
        <AdminRefresh
          label="刷新渠道"
          disabled={admin.query.isFetching}
          onClick={() => {
            void refresh()
          }}
        />
      </AdminHeading>
      <ErrorToast
        key={admin.query.errorUpdatedAt}
        message={
          failed?.message ||
          (!loading && !admin.query.data?.configured ? '请配置服务端 MODEL_ENCRYPTION_KEY' : '')
        }
        action={failed ? { label: '重新加载', onClick: () => void refresh() } : undefined}
      />
      {archive && (
        <ChannelArchive
          actor={user.id}
          restored={refresh}
          connections={connections}
          close={() => setArchive(false)}
          saved={(id) => {
            setArchive(false)
            setKeyword('')
            setStatus('')
            update({ connection: id })
            void refresh()
          }}
        />
      )}
      {transfer !== null && (
        <ChannelTransfer
          id={transfer || undefined}
          close={() => setTransfer(null)}
          created={(id) => {
            setTransfer(null)
            setKeyword('')
            setStatus('')
            update({ connection: id })
            void refresh()
          }}
        />
      )}
      <ErrorToast message={admin.error} />
      <ErrorToast message={deletionError} />
      {connections.length > 0 && !admin.query.data?.models.length && (
        <p className="mb-3 text-sm text-muted-foreground">{flow.setup}</p>
      )}
      <div className="admin-channel-workspace min-h-[58vh]">
        <aside className="admin-channel-sidebar" aria-label="渠道列表">
          <div className="admin-channel-sidebar-header">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">渠道</h2>
              <div className="flex items-center gap-1">
                <span className="admin-channel-count">{rows.length}</span>
                <AdminActions
                  label={flow.migrate}
                  disabled={!writable}
                  actions={[
                    { label: '导入渠道', icon: Download, onSelect: () => setTransfer('') },
                    { label: '批量迁移', icon: Upload, onSelect: () => setArchive(true) },
                  ]}
                />
              </div>
            </div>
            <PrimaryButton disabled={!writable} onClick={() => setEditing('new')}>
              <Plus className="size-3.5" />
              新增渠道
            </PrimaryButton>
            <div className="[&>div]:w-full">
              <AdminSearch
                aria-label="搜索渠道"
                placeholder="搜索渠道名称或地址"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
            <FormSelect aria-label="筛选渠道状态" value={status} onValueChange={setStatus}>
              <option value="">全部状态</option>
              <option value="enabled">已启用</option>
              <option value="disabled">已停用</option>
            </FormSelect>
          </div>
          <div className="admin-channel-list">
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                className="admin-channel-item"
                aria-pressed={row.id === selected?.id}
                onClick={() => update({ connection: row.id })}
              >
                <span className="admin-channel-item-topline">
                  <span className="admin-channel-item-name">{row.name}</span>
                  <ChevronRight className="admin-channel-item-arrow size-3.5" />
                </span>
                <span className="admin-channel-item-meta">
                  <span className="admin-channel-item-status" data-enabled={row.enabled}>
                    {row.enabled ? '已启用' : '已停用'}
                  </span>
                  <span>{totals.get(row.id) ?? 0} 个模型</span>
                </span>
              </button>
            ))}
            {!rows.length && (
              <span role="status" className="p-2 text-muted-foreground">
                {loading ? '读取中…' : '无匹配渠道'}
              </span>
            )}
          </div>
        </aside>
        <section aria-label="渠道详情" className="admin-channel-detail">
          {!connections.length && !loading && !failed && (
            <p className="p-6 text-sm text-muted-foreground">{flow.noChannels}</p>
          )}
          {selected && !failed && (
            <>
              <header className="admin-channel-detail-header">
                <div className="min-w-0 flex-1">
                  <h2 className="admin-channel-detail-title">{selected.name}</h2>
                  <p className="admin-channel-detail-url" title={selected.baseUrl}>
                    {selected.baseUrl}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    近 7 天调度 <RouteHealth health={health} id={selected.id} />
                  </div>
                </div>
                {check?.supported && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!writable}
                    onClick={() => {
                      void admin.mutate(() => testConnection(selected)).catch(() => {})
                    }}
                  >
                    {selected.lastTestVersion === selected.version ? check.label : '测试连接'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!writable}
                  onClick={() => setEditing(selected)}
                >
                  <Pencil className="size-3.5" />
                  编辑渠道
                </Button>
                <AdminActions
                  label={flow.more}
                  disabled={!writable}
                  actions={[
                    { label: '复制与导出', icon: Copy, onSelect: () => setTransfer(selected.id) },
                    {
                      label: flow.moveUp,
                      icon: ArrowUp,
                      disabled: !!keyword.trim() || !!status || selectedIndex < 1,
                      onSelect: () => moveSelected(-1),
                    },
                    {
                      label: flow.moveDown,
                      icon: ArrowDown,
                      disabled:
                        !!keyword.trim() || !!status || selectedIndex >= connections.length - 1,
                      onSelect: () => moveSelected(1),
                    },
                    {
                      label: '删除渠道',
                      icon: Trash2,
                      onSelect: () => void removeConnection(selected),
                    },
                  ]}
                />
              </header>
              <div className="admin-channel-model-manager overflow-auto">
                <ModelList
                  key={selected.id}
                  connection={selected}
                  admin={admin}
                  openNew={addTo === selected.id}
                  closeNew={() => setAddTo(undefined)}
                />
              </div>
            </>
          )}
        </section>
      </div>
      {editing && (
        <ConnectionEditor
          key={editing === 'new' ? 'new' : editing.id + ':' + editing.version}
          connection={editing === 'new' ? undefined : editing}
          busy={busy}
          writable={writable}
          close={() => setEditing(null)}
          reload={async () => {
            if (editing === 'new') return
            const { data, error } = await admin.query.refetch()
            if (error) throw error
            const row = data?.connections.find((item) => item.id === editing.id)
            if (!row) throw new Error('渠道不存在')
            setEditing(row)
          }}
          save={async (input, addModel) => {
            const row = await admin.mutate(
              () => saveConnection(editing === 'new' ? undefined : editing, input),
              { editorHandlesError: true },
            )
            flushSync(() => setEditing(null))
            setKeyword('')
            setStatus('')
            if (addModel) setAddTo(row.id)
            update({ connection: row.id })
          }}
        />
      )}
    </ToastProvider>
  )
}
