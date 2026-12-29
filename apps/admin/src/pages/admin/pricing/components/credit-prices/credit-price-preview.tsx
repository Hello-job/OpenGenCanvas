import { ParameterPicker } from '@/pages/admin/metering/components/parameter-picker'
import { meterMessages as t } from '@/i18n/messages/metering'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Input } from '@/components/ui/beui/input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { previewCreditPrice, quoteSupplierPrice } from '@opengencanvas/client/services/api/credits'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { creditPriceUnits, executionActions } from '@opengencanvas/client/lib/credits/execution'
import type {
  CreditPriceModel,
  CreditPricePreviewInput,
  CreditPriceRule,
  CreditPricePreview as PriceResult,
  CreditSupplierQuote,
} from '@opengencanvas/client/types/credits'
import type { Parameters } from '@opengencanvas/client/lib/models/parameters'

type SampleTokens = { input: string; output: string; cachedInput: string }
type PreviewRule = Pick<
  CreditPriceRule,
  | 'program'
  | 'action'
  | 'when'
  | 'unit'
  | 'costUnit'
  | 'cost'
  | 'settlement'
  | 'referenceImageRate'
  | 'items'
> & {
  estimate?: Pick<NonNullable<CreditPriceRule['estimate']>, 'formula'>
  money?: Pick<NonNullable<CreditPriceRule['sale']>['rates'], 'referenceImage'>
}
export const sampleFields = [
  ['input', '输入 Token 数'],
  ['output', '输出 Token 数'],
  ['cachedInput', '缓存命中 Token 数'],
] as const

export function sampleNumber(value: string) {
  if (!value) return null
  const count = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(count)) throw new Error('Token 数须为非负整数')
  return count
}

export function CreditPricePreview({
  item,
  rules,
  saveRules,
  calculateDraft,
}: {
  calculateDraft?: (input: CreditPricePreviewInput) => Promise<PriceResult>
  item: Pick<CreditPriceModel, 'model' | 'actions' | 'meters'> &
    Partial<Pick<CreditPriceModel, 'accountPricing' | 'tokenMetering' | 'provider'>> & {
      procurement?: Pick<NonNullable<CreditPriceModel['procurement']>, 'tiers'>
    }
  rules: PreviewRule[]
  saveRules: () => CreditPriceRule[]
}) {
  const { model } = item
  const calculatePrice =
    calculateDraft ?? ((input: CreditPricePreviewInput) => previewCreditPrice(model.id, input))
  const [parameters, setParameters] = useState<Parameters>(() =>
    Object.fromEntries(model.fields.map((field) => [field.key, field.default])),
  )
  const [action, setAction] = useState(item.actions[0])
  const [prompt, setPrompt] = useState('')
  const [meters, setMeters] = useState<Record<string, string>>({})
  const [total, setTotal] = useState('')
  const [tokens, setTokens] = useState<SampleTokens>({ input: '', output: '', cachedInput: '' })
  const [referenceSeconds, setReferenceSeconds] = useState('')
  const [referenceImageCount, setReferenceImageCount] = useState(String(model.minImages ?? 0))
  const countId = useId()
  const [preview, setPreview] = useState<PriceResult | null>(null)
  const [supplier, setSupplier] = useState<CreditSupplierQuote | null>(null)
  const [busy, setBusy] = useState<'price' | 'supplier' | null>(null)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const resultRef = useRef<HTMLDivElement>(null)
  const draftReview = !!calculateDraft
  useEffect(() => {
    if (draftReview && (preview || error)) resultRef.current?.scrollIntoView({ block: 'nearest' })
  }, [draftReview, preview, error])
  const rule = rules.reduce<PreviewRule | undefined>((selected, candidate) => {
    if ((candidate.action ?? item.actions[0]) !== action) return selected
    const conditions = Object.entries(candidate.when)
    return conditions.every(([key, value]) => parameters[key] === value) &&
      (!selected || conditions.length > Object.keys(selected.when).length)
      ? candidate
      : selected
  }, undefined)
  const receiptImage = model.kind === 'image' && rule?.settlement === 'apimart_billed_usd'
  const separateCost = item.provider === 'logical' || !!item.procurement
  const costTokens =
    item.provider === 'logical'
      ? item.tokenMetering
      : item.procurement?.tiers.some(
          (t) => t.action === action && (t.unit === 'token' || t.program?.plugin === 'tokens'),
        )
  const hasTokens =
    rule?.program?.plugin === 'tokens' ||
    !!costTokens ||
    (!receiptImage && (rule?.unit === 'token' || rule?.costUnit === 'token'))
  const seedance = rule?.estimate?.formula === 'seedance_pixel_frames'
  const billedTokens = rule?.settlement === 'apimart_billed_tokens' || seedance
  const referenceVideo = action === 'video_reference'
  const hasReferenceEstimate =
    (!!rule?.program && !!model.maxVideos) ||
    ((separateCost || seedance) && referenceVideo) ||
    rule?.estimate?.formula === 'output_and_reference_seconds' ||
    rule?.items?.some((item) =>
      ['reference_seconds', 'reference_floor_seconds'].includes(item.meter),
    )
  const hasReferenceImageRate = !!(
    ((rule?.program || receiptImage || separateCost) && model.maxImages) ||
    rule?.items?.some((item) => item.meter === 'reference_images') ||
    rule?.referenceImageRate ||
    rule?.money?.referenceImage ||
    rule?.cost?.referenceImage
  )

  async function calculate(kind: 'price' | 'supplier') {
    if (pending.current) return
    pending.current = true
    setBusy(kind)
    setError('')
    const sample = { parameters, templateRevision: model.revision }
    try {
      if (kind === 'supplier') {
        setSupplier(null)
        setSupplier(await quoteSupplierPrice(model.id, { ...sample, referenceVideo }))
      } else {
        setPreview(null)
        const cachedInput = billedTokens ? null : sampleNumber(tokens.cachedInput)
        const fields = Object.fromEntries(
          (item.meters ?? []).filter((f) => !!meters[f.key]).map((f) => [f.key, meters[f.key]]),
        )
        const usage =
          Object.keys(fields).length > 0 ||
          (hasTokens &&
            (billedTokens ? !!tokens.output : !!total || Object.values(tokens).some(Boolean)))
            ? {
                meters: fields,
                total: hasTokens && total ? (sampleNumber(total) ?? undefined) : undefined,
                input: !hasTokens || billedTokens ? null : sampleNumber(tokens.input),
                output: hasTokens ? sampleNumber(tokens.output) : null,
                ...(cachedInput === null ? {} : { cachedInput }),
              }
            : undefined
        setPreview(
          await calculatePrice({
            ...sample,
            action,
            prompt,
            rules: saveRules(),
            usage,
            referenceImageCount: hasReferenceImageRate ? Number(referenceImageCount) : undefined,
            referenceDurationMs:
              hasReferenceEstimate && referenceSeconds
                ? Math.round(Number(referenceSeconds) * 1000)
                : undefined,
          }),
        )
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '报价失败')
    } finally {
      setBusy(null)
      pending.current = false
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void calculate('price')
  }

  return (
    <form
      aria-label="价格试算"
      className="mt-6 grid gap-4 border-t border-line pt-6"
      onSubmit={submit}
    >
      <fieldset disabled={busy !== null} className="grid gap-4">
        <legend className="sr-only">试算规格</legend>
        {(!draftReview || item.actions.length > 1) && (
          <label className="grid gap-2">
            动作
            <Select
              value={action}
              onValueChange={(value) => {
                setAction(value)
                setPreview(null)
                setSupplier(null)
              }}
            >
              <SelectTrigger aria-label="试算动作">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {item.actions.map((value) => (
                  <SelectItem key={value} value={value}>
                    {executionActions[value] ?? value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        )}
        <ParameterPicker
          model={model}
          values={parameters}
          change={(value) => {
            setParameters(value)
            setPreview(null)
            setSupplier(null)
          }}
        />
        {hasReferenceImageRate && (
          <label htmlFor={countId} className="grid gap-2">
            参考图张数
            <Input
              id={countId}
              name="referenceImageCount"
              type="number"
              min={0}
              max={model.maxImages ?? 0}
              step={1}
              required
              value={referenceImageCount}
              onChange={(event) => {
                setReferenceImageCount(event.target.value)
                setPreview(null)
              }}
            />
          </label>
        )}
        {hasReferenceEstimate && (
          <label className="grid gap-2">
            参考视频时长（秒）
            <Input
              name="referenceSeconds"
              type="number"
              min={0}
              step={0.001}
              value={referenceSeconds}
              onChange={(event) => {
                setReferenceSeconds(event.target.value)
                setPreview(null)
              }}
            />
          </label>
        )}
        {(model.audioMode === 'tts' || receiptImage) && action === 'generation' && (
          <label className="grid gap-2">
            试算文本
            <Input
              name="prompt"
              value={prompt}
              maxLength={model.promptLimit || 10000}
              onChange={(event) => {
                setPrompt(event.target.value)
                setPreview(null)
              }}
            />
          </label>
        )}
        {item.meters?.map((f) => (
          <label key={f.key} className="grid gap-2">
            {t.variable} · {f.key} ({f.unit})
            <Input
              value={meters[f.key] ?? ''}
              inputMode="decimal"
              onChange={(e) => {
                setMeters({ ...meters, [f.key]: e.target.value })
                setPreview(null)
              }}
            />
          </label>
        ))}
        {hasTokens && rule?.program && (
          <label className="grid gap-2">
            {t.total}
            <Input
              value={total}
              inputMode="numeric"
              onChange={(e) => {
                setTotal(e.target.value)
                setPreview(null)
              }}
            />
          </label>
        )}
        {hasTokens &&
          sampleFields
            .filter(([key]) => !billedTokens || key === 'output')
            .map(([key, label]) => (
              <label key={key} className="grid gap-2">
                {billedTokens ? '回执计费 Token 数' : label}
                <Input
                  name={key}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={16}
                  value={tokens[key]}
                  onChange={(event) => {
                    setTokens({ ...tokens, [key]: event.target.value })
                    setPreview(null)
                  }}
                />
              </label>
            ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" disabled={busy !== null}>
          {busy === 'price' ? '试算中…' : '试算积分'}
        </Button>
        {item.accountPricing && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy !== null}
            onClick={() => void calculate('supplier')}
          >
            {busy === 'supplier' ? '查询中…' : '查询渠道报价'}
          </Button>
        )}
      </div>
      {(error || preview || supplier) && (
        <div ref={resultRef} className="grid scroll-mb-4 gap-2 text-sm tabular-nums">
          <FormError>{error}</FormError>
          {preview?.reserve && rule?.program && (
            <p className="text-sm">
              {t.amount} · {formatCredits(preview.reserve)} {preview.exceedsReserve && t.exceeds}
            </p>
          )}
          {preview?.videoTokens && preview.amount !== null && (
            <p className="text-sm">
              {preview.videoTokens.width} × {preview.videoTokens.height} ·{' '}
              {preview.videoTokens.framesPerSecond} fps ·{' '}
              {preview.videoTokens.formulaTokens.toLocaleString('zh-CN')} Token · 预占{' '}
              {preview.videoTokens.reservedTokens.toLocaleString('zh-CN')} Token
            </p>
          )}
          {preview?.imageOutput && preview.amount !== null ? (
            <p role="status">
              {preview.imageOutput.width} × {preview.imageOutput.height}
              {' · '}
              {preview.imageOutput.tokens.toLocaleString('zh-CN')} Token
              {' · 图片输出约 '}
              {formatCredits(preview.amount)} 积分
            </p>
          ) : preview?.estimated && preview.amount !== null ? (
            <p role="status">预估 {formatCredits(preview.amount)} 积分</p>
          ) : preview ? (
            <p role="status">
              {preview.amount === null
                ? rule?.program?.plugin === 'receipt'
                  ? t.missing
                  : hasReferenceEstimate && !referenceSeconds
                    ? '待填参考视频时长'
                    : '待填 Token 用量'
                : `${formatCredits(preview.amount)} 积分`}
              {' · '}
              {rule?.items?.length ? '组合计费' : creditPriceUnits[preview.unit]}
            </p>
          ) : null}
          {preview?.channels && <ChannelMargins channels={preview.channels} />}
          {preview && item.provider === 'logical' && !preview.channels?.length && (
            <p role="status">无匹配渠道</p>
          )}
          {preview && item.procurement && !preview.supplierEstimate && (
            <p role="status">采购成本未知</p>
          )}
          {preview?.supplierEstimate && (
            <p>
              预估成本 {preview.supplierEstimate.currency} {preview.supplierEstimate.amount}
            </p>
          )}
          {preview?.margin && (
            <p role="status">
              折合售价 ¥{preview.margin.revenueCny} · 预计毛利 ¥{preview.margin.profitCny}
              {preview.margin.percent !== undefined && ` · 毛利率 ${preview.margin.percent}%`}
            </p>
          )}
          {supplier && <SupplierQuote quote={supplier} />}
        </div>
      )}
    </form>
  )
}

const supplierUnits: Record<string, string> = {
  per_call: '次',
  per_image: '张',
  per_second: '秒',
  per_million_tokens: '百万 Token',
}
const supplierTokenLabels: Record<string, string> = {
  input: '输入',
  output: '输出',
  cache: '缓存命中',
  cached: '缓存命中',
  cached_input: '缓存命中',
  cache_write: '缓存写入',
  cache_write_1h: '缓存写入（1 小时）',
  text_input: '文本输入',
  image_input: '图片输入',
  text_output: '文本输出',
  image_output: '图片输出',
}

export function SupplierQuote({ quote }: { quote: CreditSupplierQuote }) {
  const tokenRates = Object.entries(quote.tokenUsd ?? {})
  const scope = quote.specSource === 'request' ? '规格报价' : '默认规格报价'
  const source: Record<string, string> = {
    membership: '会员价',
    user_override: '账号专属价',
    group: '分组价',
    default: '标准价',
  }
  return (
    <div role="status" className="grid gap-2">
      <span className="font-medium">
        渠道报价 {quote.estimateSeconds ? `${quote.estimateSeconds} 秒预估` : scope}
        {quote.estimated && !quote.estimateSeconds ? '（预估）' : ''}
        {source[quote.source] ? ` · ${source[quote.source]}` : ''}
      </span>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 tabular-nums">
        {quote.totalUsd !== undefined && (
          <>
            <dt>合计</dt>
            <dd>${quote.totalUsd}</dd>
          </>
        )}
        {quote.totalUsd === undefined && quote.unitUsd !== undefined && !tokenRates.length && (
          <>
            <dt>单价</dt>
            <dd>
              ${quote.unitUsd} / {supplierUnits[quote.unit] ?? quote.unit}
            </dd>
          </>
        )}
        {tokenRates.map(([key, price]) => (
          <div key={key} className="contents">
            <dt>{supplierTokenLabels[key] ?? key}</dt>
            <dd>${price} / 百万 Token</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function ChannelMargins({ channels }: { channels: NonNullable<PriceResult['channels']> }) {
  const profits = channels
    .flatMap((c) => (c.margin ? [c.margin.profitCny] : []))
    .sort((a, b) => Number(a) - Number(b))
  return (
    <div className="grid gap-2 tabular-nums">
      {profits.length > 0 && (
        <p>
          已知毛利 {profits.length} / {channels.length} · ¥{profits[0]}
          {profits.length > 1 && ' 至 ¥' + profits.at(-1)}
        </p>
      )}
      {channels.map((c) => (
        <div key={c.channelModelId}>
          {c.channelName} · {c.upstreamModel} · 成本{' '}
          {c.supplierEstimate
            ? c.supplierEstimate.currency + ' ' + c.supplierEstimate.amount
            : '未知'}{' '}
          · 毛利 {c.margin ? '¥' + c.margin.profitCny : '未知'}
          {c.margin?.percent && ' (' + c.margin.percent + '%)'}
        </div>
      ))}
    </div>
  )
}
