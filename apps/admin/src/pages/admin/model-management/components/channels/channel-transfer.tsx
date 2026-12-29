import { useState } from 'react'
import type { components } from '@opengencanvas/contracts'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Input } from '@/components/ui/beui/input'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { exportChannel, transferChannel, modelSaveError } from '../../services/model-admin'

type Bundle = components['schemas']['ChannelBundle']
type Plan = components['schemas']['TransferPlan']
export function ChannelTransfer({
  id,
  close,
  created,
}: {
  id?: string
  close: () => void
  created: (id: string) => void
}) {
  const [source, setSource] = useState<Awaited<ReturnType<typeof exportChannel>>>()
  const [bundle, setBundle] = useState<Bundle>()
  const [plan, setPlan] = useState<Plan>()
  const [copyPricing, setCopyPricing] = useState(false)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  async function run(job: () => Promise<void>, write = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      const failure = modelSaveError(e, false)
      setError(write ? failure.message : e instanceof Error ? e.message : '读取失败')
      if (write && failure.blocked) setBlocked(true)
    } finally {
      setBusy(false)
    }
  }
  function load(file: File | undefined) {
    setPlan(undefined)
    setBundle(undefined)
    setKey('')
    if (!file) return
    void run(async () => {
      if (file.size > 1800000) throw new Error('文件过大')
      const data = JSON.parse(await file.text()) as Bundle
      if (
        data?.format !== 1 ||
        typeof data.name !== 'string' ||
        typeof data.baseUrl !== 'string' ||
        !Array.isArray(data.models)
      )
        throw new Error('渠道格式错误')
      setBundle(data)
    })
  }
  function change(patch: Partial<Bundle>) {
    if (bundle) setBundle({ ...bundle, ...patch })
    setPlan(undefined)
    setKey('')
  }
  function download() {
    if (!source) return
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(source.bundle, null, 2)], { type: 'application/json' }),
    )
    const a = document.createElement('a')
    a.download = 'channel.json'
    a.href = url
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function submit() {
    if (!bundle) return
    void run(async () => {
      const next = await transferChannel({
        bundle,
        sourceId: id,
        copyPricing,
        sourceHash: source?.hash,
        preview: plan?.preview,
        apiKey: plan ? key : undefined,
      })
      if (plan) {
        if (!next.createdId) throw new Error('请刷新核对创建结果')
        created(next.createdId)
      } else setPlan(next)
    }, !!plan)
  }
  return (
    <EditorDialog
      title={id ? '复制与脱敏导出' : '导入渠道'}
      dirty={!!key || !!bundle}
      busy={busy}
      close={close}
    >
      <EditorBody>
        <fieldset disabled={busy || blocked} className="grid gap-3">
          {id ? (
            source ? (
              <Button variant="secondary" onClick={download}>
                导出脱敏配置
              </Button>
            ) : (
              <Button
                onClick={() =>
                  void run(async () => {
                    const data = await exportChannel(id)
                    setSource(data)
                    setBundle({ ...data.bundle, name: data.bundle.name + ' 副本' })
                  })
                }
              >
                读取渠道配置
              </Button>
            )
          ) : (
            <AdminField>
              渠道文件
              <Input
                type="file"
                accept=".json,application/json"
                onChange={(e) => load(e.target.files?.[0])}
              />
            </AdminField>
          )}
          {bundle && (
            <>
              <AdminField>
                新渠道名称
                <Input
                  value={bundle.name}
                  maxLength={100}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </AdminField>
              <AdminField>
                服务地址
                <Input
                  value={bundle.baseUrl}
                  onChange={(e) => change({ baseUrl: e.target.value })}
                />
              </AdminField>
              {id && (
                <Checkbox
                  label="复制当前售价、采购价和成本草稿"
                  checked={copyPricing}
                  onCheckedChange={(value) => {
                    setCopyPricing(value)
                    change({})
                  }}
                />
              )}
              {plan?.pricing && (
                <div role="status">
                  售价 {plan.pricing.sales} · 采购价 {plan.pricing.procurement} · 成本草稿{' '}
                  {plan.pricing.drafts} · 跳过失效配置 {plan.pricing.skipped}
                </div>
              )}
              {plan && (
                <>
                  <div>新增停用模型 · {plan.added.length}</div>
                  <ul>
                    {plan.added.map((name, index) => (
                      <li key={name + index}>{name}</li>
                    ))}
                  </ul>
                  {!!plan.existing.length && (
                    <div>保留同名或同地址渠道 · {plan.existing.join('、')}</div>
                  )}
                  <AdminField>
                    新 API Key
                    <Input
                      type="password"
                      autoComplete="new-password"
                      value={key}
                      onChange={(e) => setKey(e.target.value)}
                    />
                  </AdminField>
                </>
              )}
            </>
          )}
        </fieldset>
        <FormError>{error}</FormError>
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        {bundle && (
          <PrimaryButton
            disabled={busy || blocked || !bundle.name.trim() || (!!plan && !key.trim())}
            onClick={submit}
          >
            {plan ? '创建停用副本' : '预览差异'}
          </PrimaryButton>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}
