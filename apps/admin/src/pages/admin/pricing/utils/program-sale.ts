import type { CreditPriceRule } from '@opengencanvas/client/types/credits'
import { parseCredits } from '@opengencanvas/client/lib/credits/amount'
import { meterMessages as t } from '@/i18n/messages/metering'
import { cleanProgram, type Program } from '@/pages/admin/metering/utils/program'
export function programSale(
  p: Program,
  limit: string,
  action: string,
  when: CreditPriceRule['when'],
): CreditPriceRule {
  const reserve = p.plugin === 'request' ? undefined : parseCredits(limit.trim())
  if (reserve === '0') throw new Error(t.required)
  return {
    action,
    when,
    unit: 'expression',
    rate: '0',
    free: false,
    program: cleanProgram(p),
    reserve,
  }
}
