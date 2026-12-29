import {
  MoneyRateFields,
  MoneyRateSummary,
  billedTokenRates,
} from '@/pages/admin/metering/components/money-rate-fields'
import { programSale } from '@/pages/admin/pricing/utils/program-sale'
import { listings } from '@/i18n/messages/listings'
import { ProgramFields } from '@/pages/admin/metering/components/program-fields'
import { freshProgram, modelCapabilities } from '@/pages/admin/metering/utils/program'
import { meterMessages as t } from '@/i18n/messages/metering'
import { GatewayPriceEditor } from './gateway-price-editor'
import { useId, useRef, useState, type FormEvent } from 'react'
import type { components } from '@opengencanvas/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { FormSelect } from '@/components/ui/form-select'
import { Input } from '@/components/ui/beui/input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { PriceTierSection } from '@/pages/admin/metering/components/price-tier-section'
import { AdminSection } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { publishCreditPrice } from '@opengencanvas/client/services/api/credits'
import { parseCredits, formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { creditPriceUnits } from '@opengencanvas/client/lib/credits/execution'
import type {
  CreditPriceModel,
  CreditPriceInput,
  CreditPriceRule,
} from '@opengencanvas/client/types/credits'
import { CreditPricePreview } from './credit-price-preview'
import { PriceChargeItems } from './price-charge-items'
import { priceScopeName, PriceRuleScope } from '@/pages/admin/metering/components/price-rule-scope'
import { VideoPriceFormulas } from './video-price-formulas'
import {
  PriceRateSummary,
  PriceCurrencyField,
  type PriceCurrency,
} from '../supplier-pricing/supplier-rate-fields'
import { canPriceReferenceImages, priceUnits } from '@/pages/admin/metering/utils/price-units'

const tokenFields = [
  ['input', '输入积分 / 百万 Token'],
  ['output', '输出积分 / 百万 Token'],
  ['cachedInput', '缓存命中积分 / 百万 Token'],
] as const
type TokenDraft = Record<(typeof tokenFields)[number][0], string>
type CurrencySale = NonNullable<CreditPriceRule['sale']>
type EstimateDraft = Omit<NonNullable<CreditPriceRule['estimate']>, 'rate'> & {
  displayRate: string
}
type DraftRule = Omit<CreditPriceRule, 'rate' | 'tokens' | 'sale' | 'estimate'> & {
  displayRate: string
  tokens: TokenDraft
  published?: CreditPriceRule
  money?: CurrencySale['rates']
  estimate?: EstimateDraft
}
const emptyTokens: TokenDraft = { input: '', output: '', cachedInput: '' }

function outputTokenOnly(rule: DraftRule) {
  return (
    rule.settlement === 'apimart_billed_tokens' ||
    rule.estimate?.formula === 'seedance_pixel_frames'
  )
}

type Policy = components['schemas']['CreditGlobalPolicy']

function emptyRule(action: string): DraftRule {
  return { when: {}, action, unit: 'request', displayRate: '', free: false, tokens: emptyTokens }
}

function serializeRule(
  rule: DraftRule,
  currency: PriceCurrency,
  cnyPerCredit: string,
  cnyPerUsd: string,
): CreditPriceRule {
  const { action, unit, when, settlement } = rule
  if (unit === 'expression')
    return programSale(rule.program ?? freshProgram(), rule.reserve ?? '', action ?? '', when)
  const items = rule.items?.map((item) => {
    const manual = !rule.globalVersion && !rule.free
    const saleMoney = manual ? item.saleMoney : undefined
    const saleRate = manual && !saleMoney && item.saleRate ? parseCredits(item.saleRate) : undefined
    if (saleMoney && !saleMoney.rate.trim()) throw new Error('请填写附加项售价')
    if (saleRate === '0') throw new Error('收费项售价须大于零，或留空仅计成本')
    if (!saleRate && !saleMoney && !item.costRate) throw new Error('请填写收费项售价或成本')
    return {
      ...item,
      name: item.name.trim(),
      saleRate,
      saleMoney,
      fixedCredits: saleRate && item.fixedCredits ? true : undefined,
      costRate: item.costRate || undefined,
      currency: item.costRate ? item.currency : undefined,
    }
  })
  const currencies = new Set(items?.filter((item) => item.costRate).map((item) => item.currency))
  if (rule.cost) currencies.add(rule.cost.currency)
  if (currencies.size > 1) throw new Error('同一档位的供应商成本须使用相同货币')
  const pricing = {
    billMinorPerUsd: settlement === 'apimart_billed_usd' ? rule.billMinorPerUsd : undefined,
    items: items?.length ? items : undefined,
    costUnit: rule.cost ? rule.costUnit : undefined,
    reserve: unit === 'token' && rule.reserve ? parseCredits(rule.reserve) : undefined,
  }
  const cost =
    rule.cost && (outputTokenOnly(rule) && !rule.costUnit ? billedTokenRates(rule.cost) : rule.cost)
  const estimate = rule.estimate && {
    formula: rule.estimate.formula,
    rate:
      rule.globalVersion || rule.estimate.formula === 'seedance_pixel_frames'
        ? '0'
        : parseCredits(rule.estimate.displayRate),
    cost: rule.estimate.cost,
  }
  if (rule.globalVersion) {
    return {
      ...pricing,
      action,
      unit,
      when,
      cost,
      free: false,
      rate: '0',
      globalVersion: rule.globalVersion,
      estimate: rule.estimate && {
        formula: rule.estimate.formula,
        rate: '0',
        cost: rule.estimate.cost,
      },
      settlement,
    }
  }
  if (!rule.free && !rule.costUnit && currency !== 'credits') {
    const sale = {
      rates: outputTokenOnly(rule)
        ? billedTokenRates(rule.money ?? { currency })
        : (rule.money ?? { currency }),
      cnyPerCredit,
      cnyPerUsd: currency === 'USD' ? cnyPerUsd : undefined,
    }
    return {
      ...pricing,
      action,
      unit,
      when,
      cost,
      rate: '0',
      free: false,
      autoExtras: items?.some((i) => !!i.saleRate && !i.fixedCredits) || undefined,
      sale,
      estimate,
      settlement,
    }
  }
  if (unit === 'token') {
    const input = outputTokenOnly(rule) ? '0' : parseCredits(rule.tokens.input)
    const output = parseCredits(rule.tokens.output)
    const cachedInput =
      !outputTokenOnly(rule) && rule.tokens.cachedInput
        ? parseCredits(rule.tokens.cachedInput)
        : undefined
    if (input === '0' && output === '0' && (!cachedInput || cachedInput === '0')) {
      throw new Error('至少一个 Token 费率须大于零')
    }
    return {
      ...pricing,
      action,
      unit,
      when,
      cost,
      rate: '0',
      free: false,
      tokens: { input, output, cachedInput },
      estimate,
      settlement,
    }
  }
  const hasSaleItems = items?.some((item) => item.saleRate || item.saleMoney)
  const rate =
    rule.free || (!rule.displayRate && hasSaleItems) ? '0' : parseCredits(rule.displayRate)
  const additional =
    !rule.free && rule.referenceImageRate ? parseCredits(rule.referenceImageRate) : '0'
  if (!rule.free && rate === '0' && additional === '0' && !hasSaleItems)
    throw new Error('零积分须明确选择免费')
  return {
    ...pricing,
    action,
    unit,
    when,
    cost,
    rate,
    free: rule.free,
    referenceImageRate: additional === '0' ? undefined : additional,
  }
}

function initialRules(item: CreditPriceModel, policy: Policy): DraftRule[] {
  return (
    item.price?.rules.map(
      ({ rate, tokens, sale, estimate, referenceImageRate, ...rule }, index) => ({
        published: item.price?.rules[index],
        ...rule,
        globalVersion: rule.globalVersion ? policy.version : undefined,
        items: rule.items?.map((i) => ({
          ...i,
          fixedCredits: i.fixedCredits || !(rule.autoExtras || rule.globalVersion),
          saleRate: i.saleRate && formatCredits(i.saleRate),
        })),
        reserve: rule.reserve && formatCredits(rule.reserve),
        action: rule.action || item.actions[0],
        displayRate: formatCredits(rate),
        referenceImageRate: referenceImageRate && formatCredits(referenceImageRate),
        money: sale?.rates,
        estimate: estimate && {
          formula: estimate.formula,
          displayRate: formatCredits(estimate.rate),
          cost: estimate.cost,
        },
        tokens: tokens
          ? {
              input: formatCredits(tokens.input),
              output: formatCredits(tokens.output),
              cachedInput:
                tokens.cachedInput === undefined ? '' : formatCredits(tokens.cachedInput),
            }
          : emptyTokens,
      }),
    ) ?? [emptyRule(item.actions[0])]
  )
}

function DirectPriceEditor({
  configureGateway,
  replaceReceiptPricing = false,
  item,
  policy,
  close,
  saved,
  reload,
  readFailed,
}: {
  item: CreditPriceModel
  policy: Policy
  configureGateway?: () => void
  replaceReceiptPricing?: boolean
  close: () => void
  saved: () => Promise<void>
  reload: () => Promise<void>
  readFailed?: boolean
}) {
  const confirmAction = useAppConfirmation()
  const formId = useId()
  const savedSale = item.price?.rules.find((r) => r.sale)?.sale
  const savedCurrency = savedSale?.rates.currency ?? 'credits'
  const [currency, setCurrency] = useState<PriceCurrency>(savedCurrency)
  const [cnyPerCredit, setCNYPerCredit] = useState(savedSale?.cnyPerCredit ?? '')
  const [cnyPerUsd, setCNYPerUsd] = useState(savedSale?.cnyPerUsd ?? '')
  const [rules, setRules] = useState(() => initialRules(item, policy))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [tryPrice, setTryPrice] = useState(false)
  const submitting = useRef(false)
  const dirty =
    currency !== savedCurrency ||
    cnyPerCredit !== (savedSale?.cnyPerCredit ?? '') ||
    cnyPerUsd !== (savedSale?.cnyPerUsd ?? '') ||
    JSON.stringify(rules) !== JSON.stringify(initialRules(item, policy))
  const paid = rules.some(
    (rule) => !rule.program && !rule.globalVersion && !rule.free && !rule.costUnit,
  )
  function changed() {
    setTryPrice(false)
    setError('')
  }
  function change(index: number, patch: Partial<DraftRule>) {
    setRules((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)))
    changed()
  }
  function changeCurrency(next: PriceCurrency) {
    setCurrency(next)
    if (next !== 'credits') {
      setRules((prev) =>
        prev.map((r) => ({ ...r, money: r.money?.currency === next ? r.money : undefined })),
      )
    }
    changed()
  }
  const saveRules = () =>
    rules.map((rule) => serializeRule(rule, currency, cnyPerCredit, cnyPerUsd))
  async function publish(event: FormEvent) {
    event.preventDefault()
    if (submitting.current || conflict || readFailed) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const input: CreditPriceInput = {
        version: item.version,
        templateRevision: item.model.revision,
        rules: saveRules(),
        ...(replaceReceiptPricing ? { replaceReceiptPricing: true } : {}),
      }
      await publishCreditPrice(item.model.id, input)
      await saved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
      if (cause instanceof APIError && cause.status === 409) setConflict(true)
    } finally {
      setBusy(false)
      submitting.current = false
    }
  }
  return (
    <EditorDialog
      title={`${item.model.name} · ${item.connectionName}`}
      size="xl"
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <EditorBody>
        <form
          id={formId}
          aria-label="售价档位"
          method="post"
          className="grid gap-5"
          onSubmit={(event) => void publish(event)}
        >
          <FormError>{error}</FormError>
          <fieldset disabled={busy || conflict || readFailed} className="grid gap-3">
            <legend className="sr-only">售价档位</legend>
            {paid && (
              <AdminSection title="计价">
                <div className="grid gap-4 sm:grid-cols-3">
                  <PriceCurrencyField value={currency} onChange={changeCurrency} />
                  {paid && currency !== 'credits' && (
                    <label className="grid gap-2">
                      每积分人民币（¥）
                      <Input
                        name="cnyPerCredit"
                        inputMode="decimal"
                        required
                        maxLength={26}
                        value={cnyPerCredit}
                        onChange={(event) => {
                          setCNYPerCredit(event.target.value)
                          changed()
                        }}
                      />
                    </label>
                  )}
                  {paid && currency === 'USD' && (
                    <label className="grid gap-2">
                      每美元人民币（¥）
                      <Input
                        name="cnyPerUsd"
                        inputMode="decimal"
                        required
                        maxLength={26}
                        value={cnyPerUsd}
                        onChange={(event) => {
                          setCNYPerUsd(event.target.value)
                          changed()
                        }}
                      />
                    </label>
                  )}
                </div>
              </AdminSection>
            )}
            {rules.map((rule, index) => (
              <PriceTierSection
                key={index}
                scope={priceScopeName(
                  { action: rule.action ?? item.actions[0], when: rule.when ?? {} },
                  item.model,
                )}
                last={index === rules.length - 1}
                title={rules.length > 1 ? `档位 ${index + 1}` : '价格档位'}
                action={
                  rules.length > 1 && (
                    <IconButton
                      type="button"
                      aria-label={`移除档位 ${index + 1}`}
                      onClick={() => {
                        setRules((prev) => prev.filter((_, i) => i !== index))
                        changed()
                      }}
                    >
                      <Trash2 />
                    </IconButton>
                  )
                }
              >
                <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                  <label className="grid gap-2">
                    售价方式
                    <FormSelect
                      value={rule.program ? 'expression' : rule.globalVersion ? 'global' : 'manual'}
                      onValueChange={(v) => {
                        const next = emptyRule(rule.action ?? item.actions[0])
                        next.when = rule.when
                        if (v === 'expression') {
                          next.unit = 'expression'
                          next.program = freshProgram()
                        }
                        setRules((prev) => prev.map((r, i) => (i === index ? next : r)))
                        changed()
                      }}
                    >
                      {item.provider !== 'logical' && <option value="expression">{t.title}</option>}
                      {rule.globalVersion && <option value="global">按全局策略加价</option>}
                      <option value="manual">手动定价</option>
                    </FormSelect>
                  </label>
                  {rule.program ? (
                    <>
                      <ProgramFields
                        program={rule.program}
                        capabilities={modelCapabilities(item)}
                        change={(program) => change(index, { program })}
                        limit={rule.reserve}
                        setLimit={(reserve) => change(index, { reserve })}
                      />
                      <div className="sm:col-span-2">
                        <PriceRuleScope
                          target={item}
                          scope={{ action: rule.action ?? item.actions[0], when: rule.when }}
                          changeWhen={(when) => change(index, { when })}
                          changeAction={(action) => change(index, { action, when: {} })}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      {rule.globalVersion && rule.cost ? (
                        <div className="grid gap-2 sm:col-span-2">
                          {rule.published && (
                            <PriceRateSummary
                              title={priceScopeName(
                                { action: rule.action ?? item.actions[0], when: rule.when ?? {} },
                                item.model,
                              )}
                              rule={rule.published}
                            />
                          )}
                          <div className="flex flex-wrap gap-2 text-muted-foreground">
                            <span>{listings.basis}</span>
                            <MoneyRateSummary rates={rule.cost} unit={rule.unit} />
                          </div>
                        </div>
                      ) : (
                        <>
                          <label className="grid gap-2">
                            基础计量方式
                            <Select
                              value={rule.unit}
                              onValueChange={(value) =>
                                change(index, {
                                  unit: value as CreditPriceRule['unit'],
                                  free: value === 'token' ? false : rule.free,
                                  money: undefined,
                                  reserve: undefined,
                                  costUnit:
                                    !rule.globalVersion && rule.cost
                                      ? (rule.costUnit ??
                                        (rule.unit === 'expression' ? undefined : rule.unit))
                                      : undefined,
                                  cost:
                                    rule.globalVersion && rule.cost
                                      ? { currency: rule.cost.currency }
                                      : rule.cost,
                                  referenceImageRate: undefined,
                                  estimate: undefined,
                                  settlement: undefined,
                                })
                              }
                            >
                              <SelectTrigger
                                aria-label={
                                  rules.length === 1 ? '计量方式' : `档位 ${index + 1} 计量方式`
                                }
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {priceUnits(item, rule.action).map((unit) => (
                                  <SelectItem key={unit} value={unit}>
                                    {creditPriceUnits[unit]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </label>
                          {rule.unit === 'token' && item.model.kind !== 'chat' && (
                            <label className="grid gap-2">
                              单笔预占上限（积分）
                              <Input
                                inputMode="decimal"
                                value={rule.reserve ?? ''}
                                onChange={(e) => change(index, { reserve: e.target.value })}
                              />
                            </label>
                          )}
                          {item.accountPricing &&
                            ['chat', 'image'].includes(item.model.kind) &&
                            rule.unit === 'token' && (
                              <label className="grid gap-2">
                                结算公式
                                <FormSelect
                                  value={rule.settlement ?? ''}
                                  onValueChange={(v) =>
                                    change(index, {
                                      settlement: v ? 'apimart_billed_usd' : undefined,
                                    })
                                  }
                                >
                                  <option value="">输入和输出 Token</option>
                                  <option
                                    value="apimart_billed_usd"
                                    disabled={!rule.globalVersion && !rule.billMinorPerUsd}
                                  >
                                    渠道实际美元账单
                                  </option>
                                </FormSelect>
                              </label>
                            )}
                          {item.model.kind === 'video' && rule.unit === 'token' && (
                            <div className="sm:col-span-2">
                              <VideoPriceFormulas
                                action={rule.action}
                                accountPricing={item.accountPricing}
                                seedance={/seedance-[12][.-][05]/i.test(item.upstreamModel ?? '')}
                                estimate={rule.estimate?.formula}
                                settlement={rule.settlement}
                                changeEstimate={(formula) =>
                                  change(index, {
                                    estimate:
                                      formula &&
                                      (formula === 'seedance_pixel_frames'
                                        ? { displayRate: '', formula }
                                        : { displayRate: '', ...rule.estimate, formula }),
                                    settlement:
                                      formula === 'seedance_pixel_frames' ||
                                      rule.settlement === 'seedance_pixel_frames'
                                        ? undefined
                                        : rule.settlement,
                                  })
                                }
                                changeSettlement={(settlement) => change(index, { settlement })}
                              />
                            </div>
                          )}
                          {rule.estimate &&
                            rule.estimate.formula !== 'seedance_pixel_frames' &&
                            !rule.globalVersion && (
                              <label className="grid gap-2">
                                预估售价（积分 / 秒）
                                <Input
                                  name={`estimate-${index}`}
                                  value={rule.estimate.displayRate}
                                  inputMode="decimal"
                                  maxLength={17}
                                  required
                                  onChange={(event) =>
                                    change(index, {
                                      estimate: {
                                        ...rule.estimate!,
                                        displayRate: event.target.value,
                                      },
                                    })
                                  }
                                />
                              </label>
                            )}
                          {!rule.globalVersion && rule.unit !== 'token' && (
                            <Checkbox
                              className="min-h-8"
                              label="免费"
                              checked={rule.free}
                              onCheckedChange={(free) => change(index, { free })}
                            />
                          )}
                          {rule.globalVersion ? null : !rule.costUnit && currency !== 'credits' ? (
                            !rule.free && (
                              <div className="sm:col-span-2">
                                <MoneyRateFields
                                  sale
                                  rates={rule.money ?? { currency }}
                                  unit={rule.unit}
                                  referenceImages={canPriceReferenceImages(item.model, rule)}
                                  billedTokens={outputTokenOnly(rule)}
                                  onChange={(money) => change(index, { money })}
                                />
                              </div>
                            )
                          ) : rule.unit === 'token' ? (
                            tokenFields
                              .filter(([key]) => !outputTokenOnly(rule) || key === 'output')
                              .map(([key, label]) => (
                                <label key={key} className="grid gap-2">
                                  {outputTokenOnly(rule) ? '结算积分 / 百万计费 Token' : label}
                                  <Input
                                    name={`${key}-${index}`}
                                    value={rule.tokens[key]}
                                    inputMode="decimal"
                                    maxLength={17}
                                    required={key !== 'cachedInput'}
                                    onChange={(event) =>
                                      change(index, {
                                        tokens: { ...rule.tokens, [key]: event.target.value },
                                      })
                                    }
                                  />
                                </label>
                              ))
                          ) : (
                            <label className="grid gap-2">
                              基础单价（积分）
                              <Input
                                name={`rate-${index}`}
                                value={rule.free ? '0' : rule.displayRate}
                                disabled={rule.free}
                                inputMode="decimal"
                                required={
                                  !rule.free && !rule.items?.some((i) => i.saleRate || i.saleMoney)
                                }
                                onChange={(e) => change(index, { displayRate: e.target.value })}
                              />
                            </label>
                          )}
                          {!rule.globalVersion &&
                            (rule.costUnit || currency === 'credits') &&
                            !rule.free &&
                            canPriceReferenceImages(item.model, rule) && (
                              <label
                                htmlFor={`${formId}-reference-image-${index}`}
                                className="grid gap-2"
                              >
                                参考图附加价（积分 / 张）
                                <Input
                                  id={`${formId}-reference-image-${index}`}
                                  name={`reference-image-${index}`}
                                  inputMode="decimal"
                                  maxLength={17}
                                  value={rule.referenceImageRate ?? ''}
                                  onChange={(event) =>
                                    change(index, { referenceImageRate: event.target.value })
                                  }
                                />
                              </label>
                            )}
                          <div className="sm:col-span-2">
                            <PriceRuleScope
                              target={item}
                              scope={{ action: rule.action ?? item.actions[0], when: rule.when }}
                              changeAction={(action) =>
                                change(index, {
                                  action,
                                  when: {},
                                  unit: 'request',
                                  money: undefined,
                                  cost: rule.globalVersion
                                    ? { currency: rule.cost!.currency }
                                    : undefined,
                                  costUnit: undefined,
                                  reserve: undefined,
                                  referenceImageRate: undefined,
                                  estimate: undefined,
                                  settlement: undefined,
                                })
                              }
                              changeWhen={(when) => change(index, { when })}
                            />
                          </div>
                          <PriceChargeItems
                            target={item}
                            action={rule.action ?? item.actions[0]}
                            items={rule.items ?? []}
                            change={(items) => change(index, { items })}
                            free={rule.free}
                            automatic={!!rule.globalVersion}
                            allowMainRate={!rule.costUnit && currency !== 'credits'}
                            baseCny={cnyPerCredit || policy.policy.cnyPerCredit}
                            baseUsd={cnyPerUsd || policy.policy.cnyPerUsd}
                          />
                        </>
                      )}
                    </>
                  )}
                </div>
              </PriceTierSection>
            ))}
          </fieldset>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || conflict || readFailed || rules.length >= 64}
            onClick={() => {
              setRules((prev) => [...prev, emptyRule(item.actions[0])])
              changed()
            }}
          >
            <Plus className="size-3.5" aria-hidden />
            添加档位
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-expanded={tryPrice}
            disabled={busy || readFailed || conflict}
            onClick={() => setTryPrice((value) => !value)}
          >
            试算
          </Button>
        </div>
        {tryPrice && <CreditPricePreview item={item} rules={rules} saveRules={saveRules} />}
      </EditorBody>
      <EditorFooter>
        {configureGateway && (
          <Button
            type="button"
            disabled={busy || readFailed || conflict}
            onClick={async () => {
              if (!dirty || (await confirmAction('放弃草稿并切换到渠道账单换算？')))
                configureGateway()
            }}
          >
            按渠道账单换算
          </Button>
        )}
        <EditorCancel disabled={busy} />
        {conflict ? (
          <Button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!dirty || (await confirmAction('放弃草稿并载入最新价格？'))) {
                try {
                  await reload()
                  setError('')
                  setConflict(false)
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : '重新载入失败')
                }
              }
            }}
          >
            重新载入
          </Button>
        ) : (
          <Button type="submit" form={formId} disabled={busy || readFailed}>
            {busy ? '保存中…' : '发布价格'}
          </Button>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}

export function PriceEditor(props: Parameters<typeof DirectPriceEditor>[0]) {
  const receipt = props.item.price?.rules[0]?.settlement === 'new_api_quota'
  const [custom, setCustom] = useState(!receipt)
  if (!custom) return <GatewayPriceEditor {...props} configureRules={() => setCustom(true)} />
  return (
    <DirectPriceEditor
      {...props}
      configureGateway={props.item.gatewayPricing ? () => setCustom(false) : undefined}
      replaceReceiptPricing={receipt && custom}
      item={receipt && custom ? { ...props.item, price: null } : props.item}
    />
  )
}
