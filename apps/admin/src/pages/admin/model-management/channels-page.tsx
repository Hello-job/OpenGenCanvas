import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { useRouteHealth } from './hooks/use-route-health'
import { RouteHealth } from './components/channels/route-health'
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { flushSync } from 'react-dom'
import { getRouteApi, Link } from '@tanstack/react-router'
import {
  Plug,
  Copy,
  Download,
  Upload,
  ArrowDown,
  ArrowUp,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { adminNavigationMessages as nav } from '@/i18n/messages/navigation'
import { ChannelOverview } from './components/channels/channel-overview'
import { ChannelDiscovery } from './components/channels/channel-discovery'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { ErrorToast, ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { useModelAdmin } from './hooks/use-model-admin'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import { AdminRefresh } from '@/pages/admin/components/list-layout'
import { ConnectionEditor } from './components/providers/connection-editor'
import { ModelList } from './components/directory/model-list'
import { ChannelArchive } from './components/channels/channel-archive'
import { RelayPlugins } from './components/channels/relay-plugins'
import { relayMessages } from '@/i18n/messages/relay-plugins'
import { installRelay } from './services/relay-plugins'
import { ChannelTransfer } from './components/channels/channel-transfer'
import { AdminActions } from '@/pages/admin/components/actions-menu'
import {
  deleteConnection,
  previewConnectionDeletion,
  saveConnection,
  saveConnectionOrder,
  testConnection,
} from './services/model-admin'
import { APIError } from '@opengencanvas/client/services/api/auth'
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
  const [relay, setRelay] = useState(false)
  const [archive, setArchive] = useState(false)
  const [transfer, setTransfer] = useState<string | null>(null)
  const [picker, setPicker] = useState<'filter' | 'add' | null>(null)
  const connections = admin.query.data?.connections ?? []
  const models = admin.query.data?.models ?? []
  const selected = connections.find((row) => row.id === search.connection)
  const check = selected && connectionCheck(selected)
  function selectChannel(id?: string) {
    update({ connection: id, model: undefined })
    setAddTo(picker === 'add' ? id : undefined)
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
      update({ model: undefined, connection: undefined })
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
      <AdminHeading
        title={nav.channelsAndModels}
        summary={
          admin.query.data &&
          flow.summary(
            connections.length,
            models.length,
            models.filter((row) => row.enabled).length,
          )
        }
      >
        <Link
          to="/credit-prices"
          className="hover:text-admin-emphasis hidden px-1 text-xs text-muted-foreground hover:underline sm:inline"
        >
          {flow.retail}
        </Link>
        <AdminRefresh
          label="刷新渠道"
          disabled={admin.query.isFetching}
          onClick={() => {
            void refresh()
          }}
        />
        <AdminActions
          label={flow.migrate}
          disabled={!writable}
          actions={[
            { label: flow.importChannel, icon: Download, onSelect: () => setTransfer('') },
            { label: flow.moveChannels, icon: Upload, onSelect: () => setArchive(true) },
          ]}
        />
        <Button
          variant="outline"
          size="sm"
          className="rounded-action max-sm:px-2"
          disabled={!writable}
          onClick={() => setEditing('new')}
        >
          <Plus className="size-3.5" aria-hidden />
          {flow.newChannel}
        </Button>
        <Button
          variant={connections.length ? 'outline' : 'primary'}
          size="sm"
          className="rounded-action max-sm:px-2"
          disabled={!writable}
          onClick={() => setRelay(true)}
        >
          <Plug className="size-3.5" aria-hidden />
          {relayMessages.title}
        </Button>
        {!!connections.length && (
          <PrimaryButton
            className="max-sm:px-2.5"
            type="button"
            disabled={!writable || !connections.length}
            onClick={() => {
              if (selected || connections.length === 1) setAddTo((selected ?? connections[0]).id)
              else setPicker('add')
            }}
          >
            <Plus className="size-3.5" aria-hidden />
            {flow.newModel}
          </PrimaryButton>
        )}
      </AdminHeading>
      <ErrorToast
        key={admin.query.errorUpdatedAt}
        message={
          failed?.message ||
          (!loading && !admin.query.data?.configured ? '请配置服务端 MODEL_ENCRYPTION_KEY' : '')
        }
        action={failed ? { label: '重新加载', onClick: () => void refresh() } : undefined}
      />
      {relay && (
        <RelayPlugins
          actor={user.id}
          connections={connections}
          close={() => setRelay(false)}
          view={(id) => {
            setRelay(false)
            update({ connection: id, model: undefined })
            void refresh()
          }}
          install={(plugin, key, publish) =>
            admin.mutate(() => installRelay(plugin, key, publish), { editorHandlesError: true })
          }
        />
      )}
      {archive && (
        <ChannelArchive
          actor={user.id}
          restored={refresh}
          connections={connections}
          close={() => setArchive(false)}
          saved={(id) => {
            setArchive(false)
            update({ model: undefined, connection: id })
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
            update({ model: undefined, connection: id })
            void refresh()
          }}
        />
      )}
      <ErrorToast message={admin.error} />
      <ErrorToast message={deletionError} />
      {!connections.length && !loading && !failed && (
        <p className="py-6 text-center text-muted-foreground">{relayMessages.start}</p>
      )}
      {!!connections.length && (
        <ChannelOverview
          actor={user.id}
          connections={connections}
          models={models}
          selected={selected}
          health={health}
          picker={picker}
          setPicker={setPicker}
          onSelect={selectChannel}
        />
      )}
      {selected && !failed && (
        <section
          aria-label={flow.channel}
          className="admin-toolbar mb-3 flex flex-wrap items-center gap-2 border-b border-line pb-3"
        >
          <div className="min-w-0 flex-1 basis-56">
            <h2 className="truncate font-semibold">{selected.name}</h2>
            <p className="truncate text-xs text-muted-foreground" title={selected.baseUrl}>
              {selected.baseUrl}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              {flow.dispatch}
              <RouteHealth health={health} id={selected.id} />
            </div>
          </div>
          {['openai-compatible', 'apimart', 'gemini'].includes(selected.provider) && (
            <ChannelDiscovery
              key={selected.id + ':' + selected.version}
              connection={selected}
              admin={admin}
            />
          )}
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
                disabled: selectedIndex < 1,
                onSelect: () => moveSelected(-1),
              },
              {
                label: flow.moveDown,
                icon: ArrowDown,
                disabled: selectedIndex >= connections.length - 1,
                onSelect: () => moveSelected(1),
              },
              {
                label: '删除渠道',
                icon: Trash2,
                destructive: true,
                onSelect: () => void removeConnection(selected),
              },
            ]}
          />
        </section>
      )}
      {(connections.length > 0 || loading) && !failed && (
        <ModelList
          key={JSON.stringify([search.connection, search.model])}
          connection={selected}
          admin={admin}
          modelId={search.model}
          clearModel={() => update({ model: undefined })}
          addTo={
            selected?.id === addTo || (!selected && connections.length === 1) ? addTo : undefined
          }
          closeNew={() => setAddTo(undefined)}
        />
      )}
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
            if (addModel) setAddTo(row.id)
            update({ model: undefined, connection: row.id })
          }}
        />
      )}
    </ToastProvider>
  )
}
