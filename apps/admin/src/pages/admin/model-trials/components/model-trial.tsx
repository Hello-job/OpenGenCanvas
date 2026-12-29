import { ParameterPicker } from '@/pages/admin/metering/components/parameter-picker'
import { useQuery } from '@tanstack/react-query'
import { startModelTrial, trialPriceRevision } from '../services/trials'
import { useState } from 'react'
import { useModelTrials } from '../hooks/use-model-trials'
import type { components } from '@opengencanvas/contracts'
import type { GatewayItem } from '@/pages/admin/metering/types'
import { formatCredits, parseCredits } from '@opengencanvas/client/lib/credits/amount'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { Parameters } from '@opengencanvas/client/lib/models/parameters'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Input } from '@/components/ui/beui/input'
import type { Connection, Published } from '@/pages/admin/model-management/types'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'

type InputData = components['schemas']['ModelTrialInput']
const status: Record<string, string> = {
  queued: '排队中',
  submitting: '提交中',
  processing: '处理中',
  saving: '归档中',
  succeeded: '成功',
  failed: '失败',
  uncertain: '待核对',
  settled: '已结算',
  released: '已释放',
  reserved: '已预占',
}
export function trialAssetIds(text: string) {
  return text
    .trim()
    .split(/[\s,，]+/)
    .filter(Boolean)
}
export function ModelTrial({
  actor,
  model,
  provider,
  price,
  close,
}: {
  actor: string
  model: Published
  provider: Connection
  price: GatewayItem
  close: () => void
}) {
  const [prompt, setPrompt] = useState('')
  const [limit, setLimit] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [images, setImages] = useState('')
  const [videos, setVideos] = useState('')
  const [voice, setVoice] = useState('')
  const [parameters, setParameters] = useState<Parameters>(() =>
    Object.fromEntries(price.model.fields.map((f) => [f.key, f.default])),
  )
  const [pending, setPending] = useState<InputData>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const history = useModelTrials(actor, model.id)
  const retail = useQuery({
    queryKey: ['admin-trial-price', actor, model.id, price.model.revision],
    queryFn: ({ signal }) => trialPriceRevision(model.id, signal),
    retry: false,
    gcTime: 0,
  })
  const ready = retail.data?.templateRevision === price.model.revision
  async function submit() {
    if (busy) return
    setBusy(true)
    setError('')
    let payload = pending
    try {
      payload ??= {
        requestId: crypto.randomUUID(),
        modelVersion: model.version,
        connectionVersion: provider.version,
        prompt: prompt.trim(),
        parameters,
        images: trialAssetIds(images),
        videos: trialAssetIds(videos),
        voiceId: voice.trim(),
        personalDebit: true,
        limit: parseCredits(limit.trim()),
      }
      await startModelTrial(model.id, payload)
      setConfirmed(false)
      setPending(undefined)
    } catch (e) {
      const unknown = payload && (!(e instanceof APIError) || e.status >= 500)
      if (unknown) setPending(payload)
      else if (
        e instanceof APIError &&
        e.status === 409 &&
        e.code !== 'credit_confirmation_cancelled'
      )
        setConflict(true)
      setError(
        unknown
          ? '提交结果待核对，请恢复原请求'
          : e instanceof APIError && e.code === 'trial_limit_exceeded'
            ? '试运行报价超过本次上限'
            : e instanceof Error
              ? e.message
              : '提交失败',
      )
    } finally {
      setBusy(false)
      void history.refetch()
    }
  }
  return (
    <EditorDialog
      title={model.name + ' · 试运行'}
      close={close}
      dirty={!!(prompt || limit || images || videos || voice || pending)}
      busy={busy}
    >
      <EditorBody>
        <fieldset disabled={busy || !!pending || conflict} className="grid gap-3">
          <AdminField>
            提示词
            <Input
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value)
                setConfirmed(false)
              }}
            />
          </AdminField>
          <ParameterPicker
            model={price.model}
            values={parameters}
            change={(next) => {
              setParameters(next)
              setConfirmed(false)
            }}
          />
          {!!price.model.maxImages && (
            <AdminField>
              个人图片素材 ID
              <Input
                value={images}
                onChange={(e) => {
                  setImages(e.target.value)
                  setConfirmed(false)
                }}
              />
            </AdminField>
          )}
          {!!price.model.maxVideos && (
            <AdminField>
              个人视频素材 ID
              <Input
                value={videos}
                onChange={(e) => {
                  setVideos(e.target.value)
                  setConfirmed(false)
                }}
              />
            </AdminField>
          )}
          {price.model.audioMode === 'tts' && (
            <AdminField>
              声音 ID
              <Input
                value={voice}
                onChange={(e) => {
                  setVoice(e.target.value)
                  setConfirmed(false)
                }}
              />
            </AdminField>
          )}
          <AdminField>
            单次积分上限
            <Input
              inputMode="decimal"
              value={limit}
              onChange={(e) => {
                setLimit(e.target.value)
                setConfirmed(false)
              }}
            />
          </AdminField>
          <Checkbox
            label="授权真实调用并从个人钱包扣费（含影子模式）"
            checked={confirmed}
            onCheckedChange={setConfirmed}
          />
        </fieldset>
        <FormError>
          {error ||
            history.error?.message ||
            (!provider.enabled
              ? '渠道未启用'
              : !ready && !retail.isPending
                ? (retail.error?.message ?? '请先在积分定价中配置当前模型的售价')
                : '')}
        </FormError>
        <div className="mt-4 flex items-center justify-between">
          <strong>试运行记录</strong>
          <Button
            variant="ghost"
            disabled={history.isFetching}
            onClick={() => void history.refetch()}
          >
            刷新
          </Button>
        </div>
        {history.data?.map((t) => (
          <ModelTrialRecord key={t.id} trial={t} />
        ))}
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        <PrimaryButton
          disabled={
            busy ||
            conflict ||
            history.isError ||
            !history.data ||
            !provider.enabled ||
            !ready ||
            !confirmed ||
            !limit.trim() ||
            !prompt.trim()
          }
          onClick={() => void submit()}
        >
          {pending ? '恢复原请求' : '提交试运行'}
        </PrimaryButton>
      </EditorFooter>
    </EditorDialog>
  )
}

export function ModelTrialRecord({ trial: t }: { trial: components['schemas']['ModelTrial'] }) {
  return (
    <details key={t.id} className="border-b border-line py-2">
      <summary className="cursor-pointer">
        {new Date(t.createdAt).toLocaleString()} · {t.upstreamModel} ·{' '}
        {status[t.status] ?? t.status}
      </summary>
      <div className="mt-2 grid gap-2 break-all">
        <span>
          {t.modelVersion ? '模型 v' + t.modelVersion : '草稿'} · 渠道 v{t.connectionVersion} ·{' '}
          {status[t.billing.state] ?? t.billing.state}
        </span>
        <span>
          授权 {formatCredits(t.limit)} · 报价{' '}
          {t.billing.amount ? formatCredits(t.billing.amount) : '—'} · 实扣{' '}
          {t.billing.consumed ? formatCredits(t.billing.consumed) : '—'}
        </span>
        <span>请求 {t.requestId}</span>
        {t.error && <FormError>{t.error}</FormError>}
        {t.billing.tokenUsage && <span>用量 {JSON.stringify(t.billing.tokenUsage)}</span>}
        {t.billing.supplierBill && (
          <span>
            回执 {t.billing.supplierBill.amount} {t.billing.supplierBill.currency}
          </span>
        )}
        {t.text && <p className="whitespace-pre-wrap">{t.text}</p>}
        {t.assets.map((href, i) => (
          <a key={href} className="underline" href={href} target="_blank" rel="noreferrer">
            归档素材 {i + 1}
          </a>
        ))}
      </div>
    </details>
  )
}
