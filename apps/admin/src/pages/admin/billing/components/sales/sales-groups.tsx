import { PlatformSalesEditor } from './platform-sales'
import { SalesHistory } from '../accounting/accounting'
import { APIError } from '@openmera/client/services/api/auth'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { formatCredits, parseCredits } from '@openmera/client/lib/credits/amount'
import type { CreditPriceModel } from '@openmera/client/types/credits'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableCell,
  TableRowHeader,
} from '@/components/ui/table'
import {
  directory,
  assignMember,
  saveGroup,
  type Channels,
  type PlatformSales,
  type Group,
  type Override,
} from '../../services/sales'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminField } from '@/pages/admin/components/form-fields'
import { Pagination } from '@/pages/admin/components/pagination'
import { EditorBody, EditorDialog, EditorFooter } from '@/pages/admin/components/editor-dialog'
import {
  AdminSearch,
  AdminToolbar,
  AdminTablePanel,
  AdminRefresh,
} from '../../../components/list-layout'

const rates = { multiplierBps: 10000, pointsPerCny: '', pointsPerUsd: '' }
const blank: Group = {
  ...rates,
  id: '',
  name: '',
  version: 0,
  allChannels: true,
  channels: [],
  models: {},
}
const money = (v: string) => (v ? formatCredits(v) : '')
function display(v: Override): Override {
  return { ...v, pointsPerCny: money(v.pointsPerCny), pointsPerUsd: money(v.pointsPerUsd) }
}
function encode(v: Override): Override {
  return {
    ...v,
    pointsPerCny: v.pointsPerCny ? parseCredits(v.pointsPerCny) : '',
    pointsPerUsd: v.pointsPerUsd ? parseCredits(v.pointsPerUsd) : '',
  }
}
function convert(g: Group, fn: (v: Override) => Override): Group {
  return {
    ...g,
    ...fn(g),
    models: Object.fromEntries(Object.entries(g.models).map(([id, x]) => [id, fn(x)])),
  }
}

function Rates({
  value,
  change,
  model = false,
}: {
  value: Override
  model?: boolean
  change: (v: Override) => void
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <AdminField>
        倍率（基点）
        <Input
          required
          type="number"
          min={1}
          max={1000000}
          value={value.multiplierBps || ''}
          onChange={(e) => change({ ...value, multiplierBps: Number(e.target.value) })}
        />
      </AdminField>
      {(['pointsPerCny', 'pointsPerUsd'] as const).map((k) => (
        <AdminField key={k}>
          {k === 'pointsPerCny' ? '积分 / 人民币' : '积分 / 美元'}
          <Input
            type="number"
            min="0.000001"
            step="0.000001"
            placeholder={model ? '继承组汇率' : '未配置'}
            value={value[k]}
            onChange={(e) => change({ ...value, [k]: e.target.value })}
          />
        </AdminField>
      ))}
    </div>
  )
}
function GroupEditor({
  initial,
  connections,
  prices,
  close,
  saved,
}: {
  initial: Group
  connections: Channels
  prices: CreditPriceModel[]
  close: () => void
  saved: () => void
}) {
  const [g, set] = useState(() => convert(initial, display))
  const confirm = useAppConfirmation()
  const write = useMutation({
    mutationFn: async (remove: boolean) => saveGroup({ ...convert(g, encode), remove }),
    retry: false,
    onSuccess: saved,
  })
  const channels = new Map(connections.map((c) => [c.id, c.name]))
  const models = new Map(
    prices.map((p) => [
      p.model.id,
      p.model.name + (p.connectionName ? ' · ' + p.connectionName : ''),
    ]),
  )
  const conflict = write.error instanceof APIError && write.error.status === 409
  const dirty = JSON.stringify(g) !== JSON.stringify(convert(initial, display))
  return (
    <EditorDialog
      title={g.id ? '编辑销售组' : '新建销售组'}
      size="md"
      dirty={dirty}
      busy={write.isPending}
      close={close}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault()
          if (!conflict && !write.isPending) write.mutate(false)
        }}
      >
        <EditorBody>
          <fieldset disabled={write.isPending} className="grid gap-3">
            <AdminField>
              名称
              <Input
                required
                maxLength={80}
                value={g.name}
                onChange={(e) => set({ ...g, name: e.target.value })}
              />
            </AdminField>
            <Rates value={g} change={(v) => set({ ...g, ...v })} />
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={g.allChannels}
                onChange={(e) => set({ ...g, allChannels: e.target.checked, channels: [] })}
              />
              全部渠道
            </label>
            {!g.allChannels && (
              <div className="grid gap-2">
                {[...new Set([...channels.keys(), ...g.channels])].map((id) => (
                  <label className="flex items-center gap-2" key={id}>
                    <input
                      type="checkbox"
                      checked={g.channels.includes(id)}
                      onChange={(e) =>
                        set({
                          ...g,
                          channels: e.target.checked
                            ? [...g.channels, id]
                            : g.channels.filter((x) => x !== id),
                        })
                      }
                    />
                    {channels.get(id) ?? id}
                  </label>
                ))}
              </div>
            )}
            <FormSelect
              aria-label="添加模型定价"
              value="none"
              onValueChange={(id) => {
                if (id !== 'none') set({ ...g, models: { ...g.models, [id]: rates } })
              }}
            >
              <option value="none">添加模型定价</option>
              {[...models]
                .filter(([id]) => !g.models[id])
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </FormSelect>
            {Object.entries(g.models).map(([id, v]) => (
              <div key={id}>
                <div className="flex items-center justify-between">
                  {models.get(id) ?? id}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const next = { ...g.models }
                      delete next[id]
                      set({ ...g, models: next })
                    }}
                  >
                    移除
                  </Button>
                </div>
                <Rates
                  model
                  value={v}
                  change={(x) => set({ ...g, models: { ...g.models, [id]: x } })}
                />
              </div>
            ))}
            <FormError>{write.error?.message}</FormError>
          </fieldset>
        </EditorBody>
        <EditorFooter>
          {g.id && g.id !== 'default' && (
            <Button
              type="button"
              variant="ghost"
              disabled={write.isPending || conflict}
              onClick={async () => {
                if (
                  await confirm({
                    title: '删除销售组？',
                    cancelLabel: '取消',
                    confirmLabel: '删除',
                    destructive: true,
                  })
                )
                  write.mutate(true)
              }}
            >
              删除
            </Button>
          )}
          {conflict && (
            <Button
              type="button"
              onClick={async () => {
                if (
                  !dirty ||
                  (await confirm({
                    title: '放弃草稿并重新载入？',
                    cancelLabel: '取消',
                    confirmLabel: '重新载入',
                  }))
                )
                  saved()
              }}
            >
              重新载入
            </Button>
          )}
          <Button type="submit" disabled={write.isPending || conflict || !dirty}>
            保存
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
export function SalesGroups({ userId, prices }: { userId: string; prices?: CreditPriceModel[] }) {
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [platform, setPlatform] = useState<PlatformSales | null>(null)
  const [edit, setEdit] = useState<Group | null>(null)
  const cache = useQueryClient()
  const q = useQuery({
    queryKey: ['sales', userId, search, page],
    queryFn: ({ signal }) => directory(search, page, signal),
    retry: false,
  })
  const refresh = () => {
    setEdit(null)
    setPlatform(null)
    void cache.invalidateQueries({ queryKey: ['sales'] })
  }
  const assign = useMutation({ mutationFn: assignMember, retry: false, onSuccess: refresh })
  const disabled = !prices || q.isError || q.isFetching || assign.isPending
  return (
    <>
      <AdminToolbar>
        <SalesHistory />
        <Button size="sm" disabled={disabled} onClick={() => setEdit(blank)}>
          新建销售组
        </Button>
        <Button
          size="sm"
          disabled={disabled || !q.data}
          onClick={() => setPlatform(q.data?.platform ?? null)}
        >
          平台倍率
        </Button>
        <AdminRefresh disabled={q.isFetching} onClick={() => void q.refetch()} />
      </AdminToolbar>
      <AdminError
        error={q.error?.message ?? assign.error?.message ?? ''}
        retry={() => {
          assign.reset()
          void q.refetch()
        }}
      />
      <AdminTablePanel label="销售组" loading={q.isLoading}>
        <Table>
          <TableHeader>
            <tr>
              {['销售组', '渠道', '组倍率', '模型定价', '操作'].map((x) => (
                <TableHead key={x}>{x}</TableHead>
              ))}
            </tr>
          </TableHeader>
          <TableBody>
            {q.data?.groups.map((g) => (
              <tr key={g.id}>
                <TableRowHeader>{g.name}</TableRowHeader>
                <TableCell>{g.allChannels ? '全部' : g.channels.length}</TableCell>
                <TableCell>{g.multiplierBps / 10000}×</TableCell>
                <TableCell>{Object.keys(g.models).length}</TableCell>
                <TableCell>
                  <Button size="sm" disabled={disabled} onClick={() => setEdit(g)}>
                    编辑
                  </Button>
                </TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </AdminTablePanel>
      <AdminToolbar>
        <AdminSearch
          aria-label="搜索成员"
          placeholder="邮箱或用户 ID"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(0)
          }}
        />
      </AdminToolbar>
      <AdminTablePanel label="销售组成员" loading={q.isLoading}>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>用户</TableHead>
              <TableHead>销售组</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {q.data?.users.map((u) => (
              <tr key={u.userId}>
                <TableRowHeader>{u.email}</TableRowHeader>
                <TableCell>
                  <FormSelect
                    aria-label={u.email + ' 的销售组'}
                    value={u.groupId}
                    disabled={disabled}
                    onValueChange={(groupId) =>
                      assign.mutate({ userId: u.userId, version: u.version, groupId })
                    }
                  >
                    {q.data.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </FormSelect>
                </TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
        <Pagination page={page} total={q.data?.total ?? 0} onChange={setPage} />
      </AdminTablePanel>
      {platform && prices && (
        <PlatformSalesEditor
          initial={platform}
          prices={prices}
          close={() => setPlatform(null)}
          saved={refresh}
        />
      )}
      {edit && prices && q.data && (
        <GroupEditor
          connections={q.data.channels}
          initial={edit}
          prices={prices}
          close={() => setEdit(null)}
          saved={refresh}
        />
      )}
    </>
  )
}
