import { useRef, useState, type FormEvent } from 'react'
import type { components } from '@opengencanvas/contracts'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import { Input } from '@/components/ui/beui/input'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { PriceRateSummary } from '../supplier-pricing/supplier-rate-fields'
import { priceScopeName } from '@/pages/admin/metering/components/price-rule-scope'
import { updatePricingPolicy } from '../../services/provider-pricing'

type Schema = components['schemas']

export function GlobalPricingDialog({
  initial,
  models,
  close,
  saved,
}: {
  initial: Schema['CreditGlobalPolicy']
  models: CreditPriceModel[]
  close: () => void
  saved: () => Promise<void>
}) {
  const [base] = useState(initial)
  const [policy, setPolicy] = useState(base.policy)
  const [preview, setPreview] = useState<Schema['CreditPolicyPreview']>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const pending = useRef(false)
  const dirty = JSON.stringify(base.policy) !== JSON.stringify(policy)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current || blocked || !dirty) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await updatePricingPolicy(
        { version: base.version, policy, preview: preview?.preview },
        !!preview,
      )
      if (preview) await saved()
      else setPreview(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '定价设置保存失败')
      if (
        (cause instanceof APIError && cause.status === 409) ||
        (preview && (!(cause instanceof APIError) || cause.status >= 500))
      ) {
        setBlocked(true)
        setError('请关闭后重新载入设置并核对价格')
      }
      setPreview(undefined)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return (
    <EditorDialog title="全局计费设置" dirty={dirty} busy={busy} close={close}>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <EditorBody className="space-y-4">
          <fieldset disabled={busy || blocked} className="admin-field-trio gap-y-3">
            <legend className="sr-only">积分换算</legend>
            {(
              [
                ['cnyPerCredit', '每积分人民币（¥）'],
                ['cnyPerUsd', '每美元人民币（¥）'],
                ['markupPercent', '默认成本加价率（%）'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="grid min-w-0 gap-2 text-xs text-soft">
                {label}
                <Input
                  required={key !== 'cnyPerUsd'}
                  inputMode="decimal"
                  maxLength={26}
                  value={policy[key] ?? ''}
                  onChange={(event) => {
                    setPolicy({ ...policy, [key]: event.target.value })
                    setPreview(undefined)
                    setError('')
                  }}
                />
              </label>
            ))}
          </fieldset>
          <FormError>{error}</FormError>
          {preview && (
            <section className="grid gap-3 rounded-menu bg-field p-4">
              <h3 className="font-medium">受影响模型（{preview.models.length}）</h3>
              {preview.skipped?.map((row) => (
                <p key={row.modelId}>
                  {row.name} ·{' '}
                  {row.reason === 'pricing_metered'
                    ? '待填单笔预占上限'
                    : row.reason === 'invalid_credit_conversion'
                      ? '请核对成本汇率'
                      : '请核对成本档位'}
                </p>
              ))}
              {preview.models.map((row) => {
                const model = models.find((m) => m.model.id === row.modelId)
                return (
                  <details key={row.modelId}>
                    <summary>
                      {row.name} · {model?.connectionName}
                    </summary>
                    {row.rules.map(
                      (rule, index) =>
                        rule.globalVersion && (
                          <div key={index} className="my-3 grid gap-2">
                            {model &&
                              priceScopeName(
                                { ...rule, action: rule.action ?? model.actions[0] },
                                model.model,
                              )}
                            {model?.price?.rules[index] && (
                              <PriceRateSummary rule={model.price.rules[index]} title="当前售价" />
                            )}
                            <PriceRateSummary rule={rule} title="新售价" />
                          </div>
                        ),
                    )}
                  </details>
                )
              })}
            </section>
          )}
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <Button type="submit" disabled={busy || blocked || !dirty} variant="primary">
            {busy ? '处理中…' : preview ? '确认发布' : '预览变更'}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
