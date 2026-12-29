import { MoneyRateSummary } from '@/pages/admin/metering/components/money-rate-fields'
import { useState, useRef } from 'react'
import type { components } from '@opengencanvas/contracts'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import {
  EditorDialog,
  EditorBody,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'
import { AdminField } from '@/pages/admin/components/form-fields'
import { FormSelect } from '@/components/ui/form-select'
import { Input } from '@/components/ui/beui/input'
import { listings as t } from '@/i18n/messages/listings'
import { OfferFields } from './offer-fields'
import { offerOptions, newOffer } from '../../utils/listing-rules'
import {
  sharedChatRate,
  currentPrice,
  canConvert,
  listingChange,
  preferredStrategy,
  type Strategy,
} from '../../utils/listing'
import { submitListings } from '../../services/listings'
import { PriceFormula, PriceRateSummary } from '../supplier-pricing/supplier-rate-fields'
import { priceScopeName } from '@/pages/admin/metering/components/price-rule-scope'

type Schema = components['schemas']
type Preview = { input: Schema['ListingBatch']; results: Schema['ListingResult'][] }

export function PurchaseSummary({ item }: { item: CreditPriceModel }) {
  const p = item.procurement
  if (!p?.tiers.length) return t.unknown
  if (p.templateRevision !== item.model.revision) return t.invalidCost
  const tiers = sharedChatRate(item.model.kind, p.tiers) ? p.tiers.slice(0, 1) : p.tiers
  const rows = tiers.map((tier, index) => (
    <div key={index} className="grid min-w-0 gap-1 tabular-nums">
      {tiers.length > 1 && <span>{priceScopeName(tier, item.model)}</span>}
      {tier.program ? (
        <PriceFormula formula={tier.program.formula} currency={tier.cost.currency} />
      ) : (
        <MoneyRateSummary unit={tier.unit} rates={tier.cost} />
      )}
      {tier.items?.map((part, i) => (
        <span key={i}>
          {part.name} · {part.costRate} {part.currency}
        </span>
      ))}
    </div>
  ))
  return rows.length === 1 ? (
    rows[0]
  ) : (
    <details>
      <summary className="cursor-pointer">
        {t.more} ({rows.length})
      </summary>
      <div className="grid gap-2 py-2">{rows}</div>
    </details>
  )
}

export function ListingEditor({
  items,
  policy,
  close,
  saved,
}: {
  items: CreditPriceModel[]
  policy: Schema['CreditGlobalPolicy']
  close: () => void
  saved: () => Promise<void>
}) {
  const first = items[0]
  const batch = items.length > 1
  const changing = items.some((item) => item.listed)
  const available = items.every(canConvert)
  const current = !changing && items.every(currentPrice)
  const initial = preferredStrategy(items)
  const [strategy, setStrategy] = useState<Strategy>(initial)
  const [markup, setMarkup] = useState(policy.policy.markupPercent)
  const [draft, setDraft] = useState(newOffer)
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const confirm = useAppConfirmation()
  const dirty =
    strategy !== initial ||
    markup !== policy.policy.markupPercent ||
    JSON.stringify(draft) !== JSON.stringify(newOffer())
  const convert = strategy === 'global' || strategy === 'markup'
  const missingPolicy =
    convert &&
    (!policy.policy.markupPercent ||
      !policy.policy.cnyPerCredit ||
      (!policy.policy.cnyPerUsd &&
        items.some((item) => item.procurement?.tiers.some((tier) => tier.cost.currency === 'USD'))))
  async function submit() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (preview) {
        if (
          changing &&
          !(await confirm({
            title: t.changed,
            description: t.changeHint,
            confirmLabel: t.confirmChange,
            cancelLabel: t.cancel,
          }))
        )
          return
        await submitListings(preview.input, false)
        await saved()
      } else {
        const input = {
          items: items.map((item) => listingChange(item, strategy, policy.version, markup, draft)),
        }
        const response = await submitListings(input, true)
        if (
          response.items.length !== items.length ||
          items.some(
            (item) => !response.items.find((r) => r.modelId === item.model.id)?.rules?.length,
          )
        )
          throw new Error(t.staleSelection)
        setPreview({ input, results: response.items })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.fail)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <EditorDialog
      size="md"
      title={preview ? t.check : changing ? t.change : batch ? t.batch : t.add}
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <EditorBody
        key={preview ? 'preview' : 'configure'}
        className="grid content-start gap-3 text-sm"
      >
        <div className="divide-y divide-admin-line rounded-menu bg-field p-3">
          {items.map((item) => {
            const result = preview?.results.find((row) => row.modelId === item.model.id)
            return (
              <section key={item.model.id} className="grid gap-1 py-3 first:pt-0 last:pb-0">
                <h3 className="font-medium wrap-anywhere">
                  {item.model.name} · {item.connectionName}
                </h3>
                <div className="flex flex-wrap gap-x-3 text-muted-foreground">
                  <span>{t.cost}</span>
                  <PurchaseSummary item={item} />
                </div>
                {result && (
                  <div className="grid gap-2">
                    <span>{t.sale}</span>
                    {result.rules && sharedChatRate(item.model.kind, result.rules) ? (
                      <PriceRateSummary rule={result.rules[0]} />
                    ) : (
                      result.rules?.map((r, i) => (
                        <PriceRateSummary
                          key={i}
                          title={priceScopeName(
                            { action: r.action ?? 'generation', when: r.when ?? {} },
                            item.model,
                          )}
                          rule={r}
                        />
                      ))
                    )}
                  </div>
                )}
              </section>
            )
          })}
        </div>
        {preview ? (
          <p className="text-muted-foreground">{t.previews}</p>
        ) : (
          <fieldset disabled={busy} className="min-w-0">
            <AdminField>
              {t.strategy}
              <FormSelect
                aria-label={t.strategy}
                value={strategy}
                onValueChange={(v) => setStrategy(v as Strategy)}
              >
                {current && <option value="existing">{t.existing}</option>}
                {available && <option value="global">{t.global}</option>}
                {available && <option value="markup">{t.markup}</option>}
                {!batch && <option value="manual">{t.manual}</option>}
              </FormSelect>
            </AdminField>
            {convert && (
              <div className="grid gap-3">
                <div className="flex flex-wrap gap-x-4 text-muted-foreground">
                  <span>
                    {policy.policy.cnyPerCredit} {t.point}
                  </span>
                  {policy.policy.cnyPerUsd && (
                    <span>
                      {policy.policy.cnyPerUsd} {t.fx}
                    </span>
                  )}
                  {strategy === 'global' && policy.policy.markupPercent && (
                    <span>
                      {t.percent} {policy.policy.markupPercent}%
                    </span>
                  )}
                </div>
                {strategy === 'markup' && (
                  <AdminField>
                    {t.markupRate}
                    <Input
                      inputMode="decimal"
                      value={markup}
                      onChange={(e) => setMarkup(e.target.value)}
                    />
                  </AdminField>
                )}
                {missingPolicy && <p className="text-warning">{t.missingPolicy}</p>}
              </div>
            )}
            {strategy === 'manual' && !batch && (
              <OfferFields draft={draft} options={offerOptions(first)} change={setDraft} />
            )}
          </fieldset>
        )}
        <FormError>{error}</FormError>
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        {preview && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setPreview(undefined)
              setError('')
            }}
          >
            {t.back}
          </Button>
        )}
        <PrimaryButton disabled={busy || missingPolicy} onClick={() => void submit()}>
          {busy ? t.working : preview ? (changing ? t.confirmChange : t.confirm) : t.review}
        </PrimaryButton>
      </EditorFooter>
    </EditorDialog>
  )
}
