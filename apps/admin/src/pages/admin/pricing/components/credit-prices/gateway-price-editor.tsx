import { useId, useRef, useState, type FormEvent } from 'react'
import type { components } from '@openmera/contracts'
import type { CreditPriceModel } from '@openmera/client/types/credits'
import { APIError } from '@openmera/client/services/api/auth'
import { publishGatewayCreditPrice } from '@openmera/client/services/api/credits'
import { formatCredits, parseCredits } from '@openmera/client/lib/credits/amount'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import {
  EditorDialog,
  EditorBody,
  EditorCancel,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'

type GatewayPriceInput = components['schemas']['GatewayPriceInput']
type Mode = GatewayPriceInput['mode']
type ReserveTier = NonNullable<GatewayPriceInput['reserveTiers']>[number]

function reserveKey(size: string, quality: string) {
  return JSON.stringify([size, quality])
}

export function gatewayPriceLabel(item: CreditPriceModel) {
  const rule = item.price?.rules[0]
  if (rule?.settlement !== 'new_api_quota') return undefined
  if (rule.gatewayFixedRate === undefined) return '按渠道账单换算'
  if (rule.gatewayFixedRate === '0') return '免费'
  return (
    formatCredits(rule.gatewayFixedRate) +
    (item.model.kind === 'image' ? ' 积分 / 张' : ' 积分 / 次调用')
  )
}

export function GatewayPriceEditor({
  item,
  readFailed,
  close,
  reload,
  saved,
  configureRules,
}: {
  configureRules?: () => void
  item: CreditPriceModel
  readFailed?: boolean
  close: () => void
  reload: () => Promise<void>
  saved: () => Promise<void>
}) {
  const rule = item.price?.rules[0]
  const existing = rule?.settlement === 'new_api_quota'
  const rate = rule?.gatewayFixedRate
  const initialReserve = existing ? formatCredits(rule.rate) : ''
  const initialUnit = existing ? String(rule.gatewayQuotaPerUnit ?? '') : ''
  const initialMultiplier = String((rule?.gatewayMultiplierBps ?? 10000) / 10000)
  const choices = (key: string) =>
    item.model.fields.flatMap((field) =>
      field.key === key && field.kind === 'choices'
        ? field.options.flatMap(({ value, label }) =>
            typeof value === 'string' ? [{ value, label }] : [],
          )
        : [],
    )
  const sizes = choices('size')
  const qualities = choices('quality')
  const combinations =
    item.model.kind === 'image'
      ? sizes.flatMap(({ value: size }) =>
          qualities.map(({ value: quality, label: qualityLabel }) => ({
            size,
            quality,
            qualityLabel,
            key: reserveKey(size, quality),
          })),
        )
      : []
  const initialTiers = Object.fromEntries(
    (item.price?.rules ?? []).flatMap(({ when, rate }) =>
      typeof when?.size === 'string' && typeof when?.quality === 'string'
        ? [[reserveKey(when.size, when.quality), formatCredits(rate)]]
        : [],
    ),
  )
  const [tiers, setTiers] = useState<Record<string, string>>(initialTiers)
  const [reserve, setReserve] = useState(initialReserve)
  const [unit, setUnit] = useState(initialUnit)
  const [multiplier, setMultiplier] = useState(initialMultiplier)
  const initialMode = rate === undefined ? 'gateway' : rate === '0' ? 'free' : 'fixed'
  const initialValue = initialMode === 'fixed' && rate ? formatCredits(rate) : ''
  const [mode, setMode] = useState<Mode>(initialMode)
  const [value, setValue] = useState(initialValue)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const lock = useRef(false)
  const confirm = useAppConfirmation()
  const form = useId()
  const termsChanged =
    reserve !== initialReserve ||
    unit !== initialUnit ||
    multiplier !== initialMultiplier ||
    combinations.some(({ key }) => (tiers[key] ?? '') !== (initialTiers[key] ?? ''))
  const dirty =
    mode !== initialMode ||
    (mode === 'fixed' && value !== initialValue) ||
    (mode === 'gateway' &&
      (termsChanged || (existing && item.price?.templateRevision !== item.model.revision)))
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current || readFailed || conflict || !dirty) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const fixedMinor = mode === 'fixed' ? parseCredits(value) : undefined
      const updateTerms =
        mode === 'gateway' &&
        (!existing || termsChanged || item.price?.templateRevision !== item.model.revision)
      if (updateTerms && !/^(?:0|[1-9]\d{0,2})(?:\.\d{1,4})?$/.test(multiplier))
        throw new Error('售价倍率最多保留四位小数')
      const reserveTiers = updateTerms
        ? combinations.flatMap<ReserveTier>(({ size, quality, key }) => {
            const value = tiers[key]
            return value ? [{ size, quality, reserveMinor: parseCredits(value) }] : []
          })
        : undefined
      await publishGatewayCreditPrice(item.model.id, {
        version: item.version,
        templateRevision: item.model.revision,
        mode,
        fixedMinor,
        ...(updateTerms
          ? {
              reserveMinor: parseCredits(reserve),
              reserveTiers,
              quotaPerUsd: Number(unit),
              multiplierBps: Math.round(Number(multiplier) * 10000),
            }
          : {}),
      })
      await saved()
    } catch (err) {
      setError(
        err instanceof APIError && err.code === 'invalid_credit_conversion'
          ? '请先在全局定价中设置美元汇率、积分面值和加价率'
          : err instanceof Error
            ? err.message
            : '发布积分售价失败',
      )
      if (err instanceof APIError && err.status === 409) setConflict(true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <EditorDialog
      title={item.model.name + ' · 积分售价'}
      className={
        combinations.length && mode === 'gateway'
          ? 'h-auto max-h-[90dvh] max-w-4xl'
          : 'h-auto max-h-[90dvh] max-w-md'
      }
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <EditorBody>
        <form id={form} onSubmit={submit} className="grid gap-4">
          <fieldset disabled={busy || conflict || readFailed} className="grid gap-4">
            <label className="grid gap-2">
              计费方式
              <FormSelect
                aria-label="计费方式"
                value={mode}
                onValueChange={async (v) => {
                  if (v === 'rules') {
                    if (!dirty || (await confirm('放弃当前修改并编辑价格档位？')))
                      configureRules?.()
                  } else setMode(v as Mode)
                }}
              >
                {existing && <option value="fixed">固定积分</option>}
                <option value="gateway">按渠道账单换算</option>
                {existing && <option value="free">免费</option>}
                {configureRules && <option value="rules">自定义价格档位</option>}
              </FormSelect>
            </label>
            {mode === 'gateway' && (
              <>
                <label className="grid gap-2">
                  每美元额度（quota）
                  <Input
                    type="number"
                    required
                    min="1"
                    max="9000000000000000"
                    step="1"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                  />
                </label>
                <label className="grid gap-2">
                  售价倍率（全局加价后）
                  <Input
                    type="number"
                    required
                    min="0.0001"
                    max="100"
                    step="0.0001"
                    value={multiplier}
                    onChange={(e) => setMultiplier(e.target.value)}
                  />
                </label>
                <label className="grid gap-2">
                  {combinations.length ? '默认预占上限（积分）' : '每次预占上限（积分）'}
                  <Input
                    type="number"
                    required
                    min="0.000001"
                    step="0.000001"
                    value={reserve}
                    onChange={(e) => setReserve(e.target.value)}
                  />
                </label>
                {combinations.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm" aria-label="规格预占积分">
                      <thead>
                        <tr className="border-b border-border text-left">
                          <th scope="col" className="p-2">
                            尺寸
                          </th>
                          {qualities.map(({ value, label }) => (
                            <th key={String(value)} scope="col" className="p-2">
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sizes.map(({ value, label }) => (
                          <tr
                            key={String(value)}
                            className="border-b border-border last:border-b-0"
                          >
                            <th scope="row" className="p-2 text-left font-medium whitespace-nowrap">
                              {label}
                            </th>
                            {combinations
                              .filter(({ size }) => size === value)
                              .map(({ key, qualityLabel }) => (
                                <td key={key} className="p-1">
                                  <Input
                                    aria-label={label + ' · ' + qualityLabel + ' · 预占积分'}
                                    className="min-w-16"
                                    type="number"
                                    min="0.000001"
                                    step="0.000001"
                                    value={tiers[key] ?? ''}
                                    onChange={(e) => setTiers({ ...tiers, [key]: e.target.value })}
                                  />
                                </td>
                              ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
            {mode === 'fixed' && (
              <label className="grid gap-2">
                {item.model.kind === 'image' ? '每张图片积分' : '每次模型调用积分'}
                <Input
                  required
                  type="number"
                  min="0.000001"
                  step="0.000001"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              </label>
            )}
          </fieldset>
          <FormError>{error}</FormError>
        </form>
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        {conflict ? (
          <Button
            disabled={busy}
            onClick={async () => {
              if (await confirm('放弃草稿并载入最新价格？')) {
                try {
                  await reload()
                } catch (err) {
                  setError(err instanceof Error ? err.message : '载入失败')
                }
              }
            }}
          >
            重新载入
          </Button>
        ) : (
          <Button type="submit" form={form} disabled={!dirty || busy || readFailed}>
            {busy ? '发布中…' : '发布积分售价'}
          </Button>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}
