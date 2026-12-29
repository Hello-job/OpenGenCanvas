import { ProgramFields } from '@/pages/admin/metering/components/program-fields'
import { freshProgram, modelCapabilities } from '@/pages/admin/metering/utils/program'
import { meterMessages as t } from '@/i18n/messages/metering'
import { offerMessages } from '@/i18n/messages/channel-offers'
import { useId, useRef, useState } from 'react'
import type { GatewayItem, PurchaseItem } from '@/pages/admin/metering/types'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { creditPriceUnits } from '@opengencanvas/client/lib/credits/execution'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { canPriceReferenceImages, priceUnits } from '@/pages/admin/metering/utils/price-units'
import { publishProcurement, readProcurement } from '../../services/procurement'
import {
  EditorDialog,
  EditorBody,
  EditorCancel,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { PriceTierSection } from '@/pages/admin/metering/components/price-tier-section'
import { priceScopeName, PriceRuleScope } from '@/pages/admin/metering/components/price-rule-scope'
import { MeterItems } from '@/pages/admin/metering/components/meter-items'
import { MoneyRateFields } from '@/pages/admin/metering/components/money-rate-fields'

type Revision = NonNullable<GatewayItem['procurement']>
type Tier = Revision['tiers'][number]

export function procurementLabel(item: GatewayItem) {
  const p = item.procurement
  if (!p) return '未配置'
  const status =
    p.templateRevision !== item.model.revision
      ? '待核对'
      : p.tiers.length
        ? p.tiers.length + ' 档'
        : '未知'
  return 'v' + p.version + ' · ' + status
}

function suggested(item: GatewayItem): Tier[] {
  if (item.draftCosts?.length)
    return item.draftCosts.map(({ action, when, unit, cost, items }) => ({
      action,
      when,
      unit,
      cost,
      items,
    }))
  return []
}

function TierEditor({
  target,
  tier,
  change,
}: {
  target: GatewayItem
  tier: Tier
  change: (next: Tier) => void
}) {
  const { action, unit, cost, items } = tier
  return (
    <>
      <PriceRuleScope
        target={target}
        scope={tier}
        changeAction={(action) => change({ ...tier, action, when: {} })}
        changeWhen={(when) => change({ ...tier, when })}
      />
      <label className="grid gap-2">
        采购计量
        <FormSelect
          value={unit}
          onValueChange={(value) =>
            change({
              action,
              when: tier.when,
              unit: value as Tier['unit'],
              program: value === 'expression' ? freshProgram() : undefined,
              cost: { currency: cost.currency },
            })
          }
        >
          <option value="expression">{t.title}</option>
          {priceUnits(target, action).map((u) => (
            <option key={u} value={u}>
              {creditPriceUnits[u]}
            </option>
          ))}
        </FormSelect>
      </label>
      {tier.program ? (
        <>
          <label className="grid gap-2">
            {offerMessages.currency}
            <FormSelect
              value={cost.currency}
              onValueChange={(v) => change({ ...tier, cost: { currency: v as 'CNY' | 'USD' } })}
            >
              <option value="CNY">CNY</option>
              <option value="USD">USD</option>
            </FormSelect>
          </label>
          <ProgramFields
            currency={cost.currency}
            capabilities={modelCapabilities(target)}
            program={tier.program}
            change={(program) => change({ ...tier, program })}
          />
        </>
      ) : (
        <>
          <MoneyRateFields
            rates={cost}
            unit={unit}
            referenceImages={canPriceReferenceImages(target.model, tier)}
            onChange={(cost) =>
              change({
                ...tier,
                cost,
                items: items?.map((i) => ({ ...i, currency: cost.currency })),
              })
            }
          />
          <MeterItems<PurchaseItem>
            target={target}
            action={action}
            items={items ?? []}
            change={(items) => change({ ...tier, items })}
            newItem={() => ({ name: '', meter: 'request', currency: cost.currency, costRate: '' })}
            renderRate={(item, update) => (
              <label className="grid gap-2">
                {offerMessages.supplierRate}（{cost.currency}）
                <Input
                  inputMode="decimal"
                  required
                  value={item.costRate}
                  onChange={(e) => update({ costRate: e.target.value, currency: cost.currency })}
                />
              </label>
            )}
          />
        </>
      )}
    </>
  )
}

export function ProcurementEditor({
  item,
  close,
  saved,
  reload,
  readFailed,
}: {
  item: GatewayItem
  close: () => void
  saved: () => Promise<void>
  reload: () => Promise<void>
  readFailed: boolean
}) {
  const current = item.procurement
  const version = current?.version ?? 0
  const chat = item.model.kind === 'chat'
  const [tiers, setTiers] = useState<Tier[]>(
    current?.tiers ??
      (chat ? [{ action: 'inference', when: {}, unit: 'token', cost: { currency: 'USD' } }] : []),
  )
  const [history, setHistory] = useState(String(version))
  const [source, setSource] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const lock = useRef(false)
  const confirm = useAppConfirmation()
  const form = useId()
  const [initial] = useState(tiers)
  const dirty = JSON.stringify(tiers) !== JSON.stringify(initial)
  const share =
    chat &&
    tiers.length === 1 &&
    tiers[0].action === 'inference' &&
    !Object.keys(tiers[0].when).length
  const canPublish = dirty || !current || current.templateRevision !== item.model.revision
  const disabled = busy || readFailed || conflict
  async function run(fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : '采购成本操作失败')
      if (err instanceof APIError && err.status === 409) setConflict(true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function replaceDraft(next: Tier[], from?: Revision) {
    if (dirty && !(await confirm('放弃当前修改并载入档位？'))) return
    setSource(from)
    setTiers(next)
  }
  function save() {
    if (disabled || !canPublish) return
    void run(async () => {
      if (!tiers.length && !(await confirm('将新订单的采购成本标为未知？'))) return
      await publishProcurement(item.model.id, {
        version,
        templateRevision: item.model.revision,
        tiers: share ? item.actions.map((action) => ({ ...tiers[0], action })) : tiers,
      })
      await saved()
    })
  }
  const defaults = suggested(item)
  return (
    <EditorDialog title={item.model.name + ' · 采购成本'} dirty={dirty} busy={busy} close={close}>
      <EditorBody>
        <form
          id={form}
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
          className="grid gap-4"
        >
          <fieldset disabled={disabled} className="grid gap-4">
            {version > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="number"
                  aria-label="采购修订号"
                  className="w-24"
                  min={1}
                  max={version}
                  value={history}
                  onChange={(e) => setHistory(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!Number.isInteger(+history) || +history < 1 || +history > version}
                  onClick={() =>
                    void run(async () => {
                      const data = await readProcurement(item.model.id, +history)
                      await replaceDraft(data.tiers, data)
                    })
                  }
                >
                  载入修订
                </Button>
                {source && (
                  <span className="text-muted-foreground">
                    v{source.version} · {new Date(source.createdAt).toLocaleString()}
                  </span>
                )}
              </div>
            )}
            {share && <p className="text-sm text-muted-foreground">{offerMessages.chatCost}</p>}
            {tiers.map((tier, i) => (
              <PriceTierSection
                key={i}
                title={`成本档位 ${i + 1}`}
                scope={priceScopeName(tier, item.model)}
                last={i === tiers.length - 1}
                action={
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setTiers(tiers.filter((_, j) => i !== j))}
                  >
                    移除
                  </Button>
                }
              >
                <TierEditor
                  target={item}
                  tier={tier}
                  change={(next) => setTiers(tiers.map((t, j) => (i === j ? next : t)))}
                />
              </PriceTierSection>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={tiers.length >= 64}
                onClick={() =>
                  setTiers([
                    ...tiers,
                    {
                      action: item.actions[0],
                      when: {},
                      unit: 'request',
                      cost: { currency: 'CNY' },
                    },
                  ])
                }
              >
                添加成本档位
              </Button>
              {defaults.length > 0 && (
                <Button type="button" variant="ghost" onClick={() => void replaceDraft(defaults)}>
                  {offerMessages.importCost}
                </Button>
              )}
            </div>
          </fieldset>
          <FormError>{error}</FormError>
        </form>
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        {conflict ? (
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (await confirm('放弃草稿并载入最新采购成本？')) await reload()
              })
            }
          >
            重新载入
          </Button>
        ) : (
          <Button type="submit" form={form} disabled={disabled || !canPublish}>
            {busy ? '处理中…' : tiers.length ? '发布采购成本' : '标为成本未知'}
          </Button>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}
