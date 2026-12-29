import { useState } from 'react'
import type { components } from '@opengencanvas/contracts'
import { modelFlow as f } from '@/i18n/messages/model-flow'
import { formatCredits, parseCredits } from '@opengencanvas/client/lib/credits/amount'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Input } from '@/components/ui/beui/input'
import { useModelTrials } from '../hooks/use-model-trials'
import { startDraftModelTrial } from '../services/trials'
import type { ModelInput } from '@/pages/admin/model-management/types'
import { ModelTrialRecord, trialAssetIds } from './model-trial'
import { AdminDisclosure, AdminField } from '@/pages/admin/components/form-fields'

type DraftInput = components['schemas']['DraftModelTrialInput']

function trialParameters(raw: string): DraftInput['parameters'] {
  const value: unknown = JSON.parse(raw || '{}')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('参数格式无效')
  if (Object.values(value).some((v) => !['string', 'number', 'boolean'].includes(typeof v)))
    throw new Error('参数值必须是文本、数字或布尔值')
  return value as DraftInput['parameters']
}

export function DraftModelTrial({
  actor,
  version,
  kind,
  draftKey,
  chatImages,
  chatTools,
  getModel,
  updateBusy,
  updatePending,
}: {
  actor: string
  version: number
  kind: string
  draftKey: string
  chatImages: boolean
  chatTools: boolean
  getModel: () => ModelInput
  updateBusy: (busy: boolean) => void
  updatePending: (pending: boolean) => void
}) {
  const [toolProbe, setToolProbe] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [rate, setRate] = useState('')
  const [limit, setLimit] = useState('')
  const [imageIds, setImageIds] = useState('')
  const [videoIds, setVideoIds] = useState('')
  const [rawParams, setRawParams] = useState('')
  const [consent, setConsent] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<DraftInput>()
  const [conflict, setConflict] = useState(false)
  const [submitted, setSubmitted] = useState('')
  const history = useModelTrials(actor, 'draft')
  const binding = JSON.stringify([
    draftKey,
    version,
    prompt,
    rate,
    limit,
    imageIds,
    toolProbe,
    videoIds,
    rawParams,
  ])
  const confirmed = consent === binding
  const result = history.data?.find((t) => t.requestId === submitted) ?? history.data?.[0]
  const isMedia = kind === 'image' || kind === 'video'

  async function submit() {
    if (busy || (!pending && !confirmed)) return
    setError('')
    let payload = pending
    setBusy(true)
    updateBusy(true)
    try {
      payload ??= {
        requestId: crypto.randomUUID(),
        modelVersion: 0,
        connectionVersion: version,
        personalDebit: true,
        limit: parseCredits(limit.trim()),
        prompt: prompt.trim(),
        parameters: kind !== 'chat' ? trialParameters(rawParams) : {},
        images: isMedia || chatImages ? trialAssetIds(imageIds) : [],
        toolProbe: chatTools && toolProbe,
        videos: kind === 'video' ? trialAssetIds(videoIds) : [],
        draft: getModel(),
        draftRate: parseCredits(rate.trim()),
      }
      await startDraftModelTrial(payload)
      setSubmitted(payload.requestId)
      setConsent('')
      setPending(undefined)
      updatePending(false)
    } catch (cause) {
      const unknown = !!payload && (!(cause instanceof APIError) || cause.status >= 500)
      if (unknown) {
        setPending(payload)
        updatePending(true)
      } else {
        setPending(undefined)
        updatePending(false)
        if (cause instanceof APIError && cause.status === 409) setConflict(true)
      }
      setError(
        unknown
          ? '提交结果待核对，请恢复原请求'
          : conflict || (cause instanceof APIError && cause.status === 409)
            ? '配置冲突，请关闭并重新读取'
            : cause instanceof Error
              ? cause.message
              : '提交失败',
      )
    } finally {
      setBusy(false)
      updateBusy(false)
      void history.refetch()
    }
  }

  return (
    <AdminDisclosure title="试运行草稿">
      <p className="mb-4 text-sm text-muted-foreground">{f.trial}</p>
      <fieldset disabled={busy || !!pending || conflict}>
        <AdminField>
          提示词
          <Input value={prompt} maxLength={16000} onChange={(e) => setPrompt(e.target.value)} />
        </AdminField>
        {kind !== 'chat' && (
          <AdminField>
            参数覆盖（JSON）
            <Input value={rawParams} onChange={(e) => setRawParams(e.target.value)} />
          </AdminField>
        )}
        {(isMedia || chatImages) && (
          <AdminField>
            个人图片素材 ID
            <Input value={imageIds} onChange={(e) => setImageIds(e.target.value)} />
          </AdminField>
        )}
        {kind === 'video' && (
          <AdminField>
            个人视频素材 ID
            <Input value={videoIds} onChange={(e) => setVideoIds(e.target.value)} />
          </AdminField>
        )}
        {chatTools && (
          <Checkbox label="校验工具调用" checked={toolProbe} onCheckedChange={setToolProbe} />
        )}
        <AdminField>
          本次售价（积分）
          <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        </AdminField>
        <AdminField>
          单次积分上限
          <Input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </AdminField>
        <Checkbox
          label="授权真实调用并从个人钱包扣费"
          checked={confirmed}
          onCheckedChange={(checked) => setConsent(checked ? binding : '')}
        />
      </fieldset>
      <FormError>{error || history.error?.message}</FormError>
      <Button
        type="button"
        className="mt-3"
        disabled={
          busy ||
          conflict ||
          (!pending && (!confirmed || !prompt.trim() || !rate.trim() || !limit.trim()))
        }
        onClick={() => void submit()}
      >
        {pending ? '恢复原请求' : '提交试运行'}
      </Button>
      {result && <ModelTrialRecord key={result.id} trial={result} />}
      {pending && result?.requestId === pending.requestId && (
        <span className="block text-muted-foreground">已受理 · {formatCredits(result.limit)}</span>
      )}
    </AdminDisclosure>
  )
}
