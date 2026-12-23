import { useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import type { CreditPriceModel } from '@openmera/client/types/credits'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { PrimaryButton } from '@openmera/ui/components/ui/button'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { LogicalProductSettings } from './logical-product-settings'
import { AdminModelPicker } from '@/pages/admin/model-management/components/directory/admin-model-picker'
import { AdminField, AdminNumber } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { modelSaveError } from '@/pages/admin/model-management/services/model-admin'
import type { LogicalModel, LogicalModelInput } from '../types'

type Route = LogicalModelInput['routes'][number]

export function LogicalModelEditor({
  model,
  channels,
  busy,
  writable,
  close,
  save,
  reload,
}: {
  model?: LogicalModel
  channels: Map<string, CreditPriceModel>
  busy: boolean
  writable: boolean
  close: () => void
  save: (input: LogicalModelInput) => Promise<void>
  reload: () => Promise<void>
}) {
  const confirm = useAppConfirmation()
  const initial: LogicalModelInput = {
    presentation: model?.presentation ?? {},
    overrides: model?.overrides ?? {},
    name: model?.name ?? '',
    enabled: model?.enabled ?? false,
    pricePolicy: model?.pricePolicy ?? 'unified',
    routingMode: model?.routingMode ?? 'stable',
    routes: model?.routes ?? [],
    version: model?.version ?? 0,
  }
  const [draft, setDraft] = useState(initial)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const taken = new Set(draft.routes.map((route) => route.channelModelId))
  const kind = draft.routes
    .map((route) => channels.get(route.channelModelId)?.model.kind)
    .find(Boolean)
  const choices = [...channels.values()]
    .filter((entry) => !taken.has(entry.model.id) && (!kind || kind === entry.model.kind))
    .map((entry) => ({
      id: entry.model.id,
      name: `${entry.connectionName} · ${entry.model.name}${entry.enabled ? '' : '（已停用）'}`,
      kind: entry.model.kind,
      upstreamModel: entry.upstreamModel,
    }))
  function changeRoute(id: string, patch: Partial<Route>) {
    setDraft({
      ...draft,
      routes: draft.routes.map((route) =>
        route.channelModelId === id ? { ...route, ...patch } : route,
      ),
    })
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!dirty || busy || blocked || !writable || !draft.routes.length) return
    setError('')
    try {
      await save({
        ...draft,

        name: draft.name.trim(),
      })
    } catch (cause) {
      const failure = modelSaveError(cause, !!model)
      setError(failure.message)
      setBlocked(failure.blocked)
    }
  }
  async function readLatest() {
    if (dirty && !(await confirm('放弃当前修改并读取最新配置？'))) return
    try {
      await reload()
      setDraft(initial)
      setBlocked(false)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重新载入失败')
    }
  }
  return (
    <EditorDialog
      title={model ? '编辑前台模型' : '新增前台模型'}
      dirty={dirty}
      busy={busy}
      close={close}
      className="h-auto max-h-[90dvh]"
    >
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => void submit(event)}>
        <EditorBody>
          <fieldset disabled={busy || blocked} className="min-w-0">
            <div className="grid gap-x-4 sm:grid-cols-2">
              <AdminField>
                显示名称
                <Input
                  required
                  maxLength={100}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </AdminField>
              <AdminField>
                售价策略
                <FormSelect
                  aria-label="售价策略"
                  value={draft.pricePolicy}
                  onValueChange={(value) =>
                    setDraft({ ...draft, pricePolicy: value === 'channel' ? 'channel' : 'unified' })
                  }
                >
                  <option value="unified">统一售价</option>
                  <option value="channel">沿用渠道售价</option>
                </FormSelect>
              </AdminField>
            </div>
            <AdminField>
              同优先级调度
              <FormSelect
                aria-label="同优先级调度"
                value={draft.routingMode ?? 'stable'}
                onValueChange={(value) =>
                  setDraft({ ...draft, routingMode: value === 'request' ? 'request' : 'stable' })
                }
              >
                <option value="stable">按空间和参数稳定分配</option>
                <option value="request">按请求加权分配</option>
              </FormSelect>
            </AdminField>
            <Checkbox
              label="启用前台模型"
              checked={draft.enabled}
              onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
            />
            <h3 className="mt-6 mb-2 font-semibold">供应线路</h3>
            <AdminModelPicker
              key={draft.routes.map((r) => r.channelModelId).join(',')}
              choices={choices}
              value=""
              disabled={busy || blocked || !writable || !choices.length}
              onSelect={(channelModelId) => {
                if (!choices.some((c) => c.id === channelModelId)) return
                setDraft({
                  ...draft,
                  routes: [
                    ...draft.routes,
                    { channelModelId, enabled: true, priority: 100, weight: 1 },
                  ],
                })
              }}
            />
            <ul className="mt-3 min-h-36 divide-y divide-admin-line">
              {draft.routes.map((route) => {
                const id = route.channelModelId
                const channel = channels.get(id)
                const label = channel
                  ? `${channel.connectionName} · ${channel.model.name}`
                  : `已移除 · ${id}`
                return (
                  <li
                    key={id}
                    className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_6rem_6rem_auto]"
                  >
                    <Checkbox
                      className="col-span-3 min-h-10 break-all sm:col-span-1"
                      label={label}
                      checked={route.enabled}
                      onCheckedChange={(enabled) => changeRoute(id, { enabled })}
                    />
                    <AdminField className="mb-0">
                      优先级
                      <AdminNumber
                        label={`${label} 优先级`}
                        min={0}
                        max={1000}
                        value={route.priority}
                        onChange={(priority) => changeRoute(id, { priority })}
                      />
                    </AdminField>
                    <AdminField className="mb-0">
                      权重
                      <AdminNumber
                        label={`${label} 权重`}
                        min={1}
                        max={1000}
                        value={route.weight}
                        onChange={(weight) => changeRoute(id, { weight })}
                      />
                    </AdminField>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`移除 ${label}`}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          routes: draft.routes.filter((r) => r.channelModelId !== id),
                        })
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </li>
                )
              })}
            </ul>
            <LogicalProductSettings draft={draft} change={setDraft} channels={channels} />
          </fieldset>
          <FormError>{error}</FormError>
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          {blocked && model ? (
            <PrimaryButton type="button" disabled={busy} onClick={() => void readLatest()}>
              读取最新配置
            </PrimaryButton>
          ) : (
            <PrimaryButton
              type="submit"
              disabled={
                busy || !writable || !dirty || blocked || !draft.routes.length || !draft.name.trim()
              }
            >
              {busy ? '保存中…' : '保存'}
            </PrimaryButton>
          )}
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
