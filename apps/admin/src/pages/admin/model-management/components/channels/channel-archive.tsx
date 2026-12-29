import { useState } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useChannelArchives } from '../../hooks/use-channel-archives'
import type { components } from '@opengencanvas/contracts'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import type { Connection } from '../../types'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import {
  exportArchive,
  importArchive,
  modelSaveError,
  restoreChannelArchive,
} from '../../services/model-admin'

type FileData = components['schemas']['ChannelArchive']
type Plan = components['schemas']['ArchivePlan']
type Target = components['schemas']['ArchiveImport']['targets'][number]

function requiresNewKey(bundle: { provider: string; baseUrl: string }) {
  return (
    bundle.provider !== 'apimart' ||
    bundle.baseUrl.replace(/\/+$/, '') !== 'https://api.apimart.ai/v1'
  )
}

async function readArchive(file: File) {
  if (file.size > 1800000) throw new Error('文件过大')
  const data: FileData = JSON.parse(await file.text())
  if (
    data?.format !== 2 ||
    data.scale !== 1000000 ||
    !Array.isArray(data.channels) ||
    !data.channels.length ||
    data.channels.length > 32 ||
    data.channels.some(
      (c) =>
        typeof c?.bundle?.name !== 'string' ||
        typeof c.bundle.baseUrl !== 'string' ||
        !Array.isArray(c.bundle.models) ||
        c.bundle.models.some((m) => typeof m?.name !== 'string') ||
        (c.prices !== undefined && !Array.isArray(c.prices)),
    )
  )
    throw new Error('迁移文件格式错误')
  return data
}

export function ChannelArchive({
  actor,
  restored,
  connections,
  close,
  saved,
}: {
  actor: string
  restored: () => Promise<unknown>
  connections: Connection[]
  close: () => void
  saved: (id: string) => void
}) {
  const [opened, setOpened] = useState(false)
  const history = useChannelArchives(actor, opened)
  const confirm = useAppConfirmation()
  const [ids, choose] = useState<string[]>([])
  const [file, setFile] = useState<FileData>()
  const [targets, setTargets] = useState<Target[]>([])
  const [pricing, setPricing] = useState(false)
  const [disable, setDisable] = useState(false)
  const [plan, setPlan] = useState<Plan>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState(false)
  const active = plan?.changes.some((c) => c.enabled)
  async function run(job: () => Promise<void>, write = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      const failure = modelSaveError(e, true)
      setError(write ? failure.message : e instanceof Error ? e.message : '读取失败')
      if (write && failure.blocked) setBlocked(true)
    } finally {
      setBusy(false)
    }
  }
  function reset() {
    setPlan(undefined)
    setDisable(false)
    setError('')
    setTargets((old) => old.map(({ target }) => ({ target })))
  }
  function download() {
    void run(async () => {
      const data = await exportArchive(ids, pricing)
      const href = URL.createObjectURL(
        new Blob([JSON.stringify(data)], { type: 'application/json' }),
      )
      const a = document.createElement('a')
      a.href = href
      a.download = 'channels-v2.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    })
  }
  function submit() {
    if (!file) return
    void run(async () => {
      const result = await importArchive({
        archive: file,
        targets,
        includePricing: pricing,
        preview: plan?.preview,
        disableMatched: disable,
      })
      if (plan) {
        if (!result.ids[0]) throw new Error('请刷新核对迁移结果')
        saved(result.ids[0])
      } else setPlan(result)
    }, !!plan)
  }
  const rows = file?.channels.flatMap((c) =>
    c.bundle.models.map((model, i) => ({ model, price: pricing ? c.prices?.[i] : undefined })),
  )
  return (
    <EditorDialog title="批量迁移" dirty={!!file} busy={busy} close={close}>
      <EditorBody>
        {!file && (
          <details className="mb-4" onToggle={(e) => setOpened(e.currentTarget.open)}>
            <summary className="cursor-pointer py-2">迁移记录与恢复</summary>
            <FormError>{history.error?.message}</FormError>
            {history.data?.pages.flat().map((batch) => (
              <details key={batch.id} className="border-b border-line py-2">
                <summary className="cursor-pointer">
                  {new Date(batch.createdAt).toLocaleString()} · {batch.models[0]?.channel} ·{' '}
                  {batch.models.length} 项{batch.restoredAt ? ' · 已恢复' : ''}
                </summary>
                <div className="grid gap-2 py-2 break-all">
                  <span>批次 {batch.id}</span>
                  <span>提交人 {batch.actorId}</span>
                  {batch.models.map((m, index) => (
                    <span key={index}>
                      {m.channel} ·{' '}
                      {m.name
                        ? m.name +
                          ' · ' +
                          (m.archive ? '归档新增型号' : m.enable ? '恢复并启用' : '恢复并停用')
                        : '无型号变更'}
                      {m.newChannel ? ' · 渠道保留停用' : ''}
                      {m.modelId && (
                        <span className="block">
                          型号 {m.previous.model} → {m.imported.model} · 售价 {m.previous.sale} →{' '}
                          {m.imported.sale} · 采购 {m.previous.cost} → {m.imported.cost}
                        </span>
                      )}
                    </span>
                  ))}
                  {batch.restoredAt ? (
                    <span>
                      恢复人 {batch.restoredBy} · {new Date(batch.restoredAt).toLocaleString()}
                    </span>
                  ) : (
                    <Button
                      disabled={busy || blocked || history.isError || history.isFetching}
                      onClick={() =>
                        void run(async () => {
                          if (
                            !(await confirm({
                              title: '恢复迁移前配置？',
                              description:
                                '恢复顺序、型号展示、启用状态和价格。新增型号将归档，新增渠道保留停用。历史订单不变。',
                              confirmLabel: '确认恢复',
                              cancelLabel: '取消',
                              destructive: true,
                            }))
                          )
                            return
                          await restoreChannelArchive(batch.id)
                          await Promise.all([history.refetch(), restored()])
                        }, true)
                      }
                    >
                      恢复此批次
                    </Button>
                  )}
                </div>
              </details>
            ))}
            {history.hasNextPage && (
              <Button
                disabled={busy || history.isFetching}
                onClick={() => void history.fetchNextPage()}
              >
                更早记录
              </Button>
            )}
          </details>
        )}
        <fieldset disabled={busy || blocked} className="grid gap-3">
          <AdminField>
            迁移文件
            <Input
              type="file"
              accept=".json,application/json"
              disabled={!!file}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f)
                  void run(async () => {
                    const data = await readArchive(f)
                    setFile(data)
                    setPricing(false)
                    setTargets(data.channels.map(() => ({})))
                  })
              }}
            />
          </AdminField>
          <Checkbox
            label="包含售价和采购价"
            checked={pricing}
            onCheckedChange={(v) => {
              setPricing(v)
              reset()
            }}
          />
          {!file
            ? connections.map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.name}
                  checked={ids.includes(c.id)}
                  onCheckedChange={(v) =>
                    choose(v ? [...ids, c.id] : ids.filter((id) => id !== c.id))
                  }
                />
              ))
            : file.channels.map(({ bundle }, i) => (
                <div className="grid gap-2" key={i}>
                  <AdminField>
                    {bundle.name} · {bundle.models.length} 个型号
                    <FormSelect
                      disabled={busy || blocked}
                      value={targets[i]?.target || 'new'}
                      onValueChange={(v) => {
                        reset()
                        setTargets((old) =>
                          old.map((t, j) =>
                            i === j ? { target: v === 'new' ? undefined : v } : t,
                          ),
                        )
                      }}
                    >
                      <option value="new">新建停用渠道</option>
                      {connections
                        .filter(
                          (c) =>
                            c.provider === bundle.provider &&
                            c.baseUrl === bundle.baseUrl &&
                            !!c.newApiReceipts === bundle.newApiReceipts,
                        )
                        .map((c) => (
                          <option value={c.id} key={c.id}>
                            合并至 {c.name}
                          </option>
                        ))}
                    </FormSelect>
                  </AdminField>
                  <AdminField>
                    服务地址
                    <Input
                      value={bundle.baseUrl}
                      disabled={!!targets[i]?.target}
                      onChange={(e) => {
                        reset()
                        setFile({
                          ...file,
                          channels: file.channels.map((c, j) =>
                            i === j ? { ...c, bundle: { ...bundle, baseUrl: e.target.value } } : c,
                          ),
                        })
                      }}
                    />
                  </AdminField>
                  {!targets[i]?.target && (
                    <AdminField>
                      新渠道名称
                      <Input
                        value={bundle.name}
                        onChange={(e) => {
                          reset()
                          setFile({
                            ...file,
                            channels: file.channels.map((c, j) =>
                              i === j ? { ...c, bundle: { ...bundle, name: e.target.value } } : c,
                            ),
                          })
                        }}
                      />
                    </AdminField>
                  )}
                  {plan && !targets[i]?.target && (
                    <AdminField>
                      {requiresNewKey(bundle) ? '新 API Key' : '新 API Key（可稍后配置）'}
                      <Input
                        type="password"
                        autoComplete="new-password"
                        value={targets[i]?.key ?? ''}
                        onChange={(e) =>
                          setTargets((old) =>
                            old.map((t, j) => (i === j ? { key: e.target.value } : t)),
                          )
                        }
                      />
                    </AdminField>
                  )}
                </div>
              ))}
          {plan?.channelOrders?.map((order, i) => (
            <span key={i}>
              {order.channel} · 渠道顺序 {order.previous ?? '新增'} → {order.imported}
            </span>
          ))}
          {plan?.changes.map((c, i) => (
            <details key={i}>
              <summary className="cursor-pointer py-2">
                {c.channel} · {c.name} · {c.before ? '覆盖并停用' : '新增停用'}
              </summary>
              {c.before && (
                <>
                  <strong>当前配置</strong>
                  <pre className="break-all whitespace-pre-wrap">
                    {JSON.stringify({ model: c.before, price: c.oldPrice }, null, 2)}
                  </pre>
                </>
              )}
              <strong>导入配置</strong>
              <pre className="break-all whitespace-pre-wrap">
                {JSON.stringify(rows?.[i], null, 2)}
              </pre>
            </details>
          ))}
          {active && (
            <Checkbox
              label="确认停用并覆盖已启用的匹配型号"
              checked={disable}
              onCheckedChange={setDisable}
            />
          )}
        </fieldset>
        <FormError>{error}</FormError>
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        {!file ? (
          <Button disabled={busy || ids.length < 1 || ids.length > 32} onClick={download}>
            导出所选渠道
          </Button>
        ) : (
          <PrimaryButton
            disabled={
              busy ||
              blocked ||
              (!!plan &&
                ((!!active && !disable) ||
                  targets.some(
                    (t, i) =>
                      !t.target && !t.key?.trim() && requiresNewKey(file.channels[i].bundle),
                  )))
            }
            onClick={submit}
          >
            {plan ? '确认迁移' : '预览差异'}
          </PrimaryButton>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}
