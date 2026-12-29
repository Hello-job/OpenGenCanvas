import { programSale } from '@/pages/admin/pricing/utils/program-sale'
import { meterMessages as t } from '@/i18n/messages/metering'
import { offerMessages as m } from '@/i18n/messages/channel-offers'
import { modelCapabilities, freshProgram, type Program } from '@/pages/admin/metering/utils/program'
import { priceUnits } from '@/pages/admin/metering/utils/price-units'
import { parseCredits } from '@opengencanvas/client/lib/credits/amount'
import type { CreditPriceModel, CreditPriceRule as Rule } from '@opengencanvas/client/types/credits'
type Unit = Rule['unit']
type Mode = Unit | 'free'
type Rates = { rate: string; input: string; output: string; cachedInput: string }
export type OfferDraft = {
  mode?: Mode
  program: Program
  axis?: string
  tiers?: Record<string, Program>
  sale: Rates
  reserve: string
}

export function newOffer(): OfferDraft {
  const blank = { rate: '', input: '', output: '', cachedInput: '' }
  return {
    program: freshProgram(),
    sale: { ...blank },
    reserve: '',
  }
}

export function offerOptions(item: CreditPriceModel) {
  const { model } = item
  const chat = model.kind === 'chat'
  const units: Unit[] = priceUnits(item, item.actions[0])
  const preferred = chat
    ? 'token'
    : model.kind === 'video'
      ? 'second'
      : model.audioMode === 'tts'
        ? 'kilochars'
        : 'request'
  if (units.includes(preferred)) units.unshift(...units.splice(units.indexOf(preferred), 1))
  const axes = model.fields.flatMap((f) =>
    f.kind === 'choices'
      ? [{ key: f.key, label: f.label, values: f.options.map((o) => o.value) }]
      : [],
  )
  return { chat, units, axes, capabilities: modelCapabilities(item) }
}
export function selectedRates(d: OfferDraft, units: Unit[]) {
  const mode = d.mode ?? units[0]
  const unit = mode === 'free' ? 'request' : mode
  return { mode, unit }
}
function tokens(r: Rates, convert: (v: string) => string) {
  return {
    input: convert(r.input.trim()),
    output: convert(r.output.trim()),
    ...(r.cachedInput.trim() ? { cachedInput: convert(r.cachedInput.trim()) } : {}),
  }
}
export function buildOffer(
  d: OfferDraft,
  { chat, units, axes, capabilities }: ReturnType<typeof offerOptions>,
): Rule[] {
  const { mode, unit } = selectedRates(d, units)
  function usable(unit: Unit, program: Program) {
    if (unit !== 'expression') return units.includes(unit)
    return (
      program.plugin === 'request' ||
      (program.plugin === 'tokens' ? capabilities.tokens : !!capabilities.meters.length)
    )
  }
  if ((unit !== 'expression' || !d.axis) && !usable(unit, d.program)) throw new Error(m.invalidUnit)
  const free = mode === 'free'
  const rate =
    free || unit === 'expression' || unit === 'token' ? '0' : parseCredits(d.sale.rate.trim())
  const tokenRates = unit === 'token' ? tokens(d.sale, parseCredits) : undefined
  if (
    !free &&
    unit !== 'expression' &&
    rate === '0' &&
    Object.values(tokenRates ?? {}).every((v) => v === '0')
  )
    throw new Error(m.positive)
  let reserve: string | undefined
  if (!chat && unit === 'token') {
    reserve = d.reserve.trim() ? parseCredits(d.reserve.trim()) : '0'
    if (reserve === '0') throw new Error(m.invalidReserve)
  }
  const actions = chat ? ['inference', 'compaction', 'memory_extraction'] : ['generation']
  const axis = axes.find((a) => a.key === d.axis)
  if (unit === 'expression' && d.axis && !axis?.values.length) throw new Error(t.dimensionChanged)
  const sale =
    unit === 'expression'
      ? actions.flatMap((action) =>
          axis
            ? axis.values.map((value) => {
                const program = d.tiers?.[JSON.stringify(value)]
                if (!program || !usable(unit, program)) throw new Error(t.required)
                return programSale(program, d.reserve, action, { [axis.key]: value })
              })
            : [programSale(d.program, d.reserve, action, {})],
        )
      : actions.map((action) => ({
          action,
          when: {},
          free,
          unit,
          rate,
          tokens: tokenRates,
          reserve,
        }))
  if (sale.length > 64) throw new Error(t.max)
  return sale
}
