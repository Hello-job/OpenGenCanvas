import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import { creditPriceMessages } from '@/i18n/messages/credit-prices'

export function creditPriceStatus(item: CreditPriceModel) {
  if (!item.price) return creditPriceMessages.unconfigured
  return item.price.templateRevision === item.model.revision
    ? creditPriceMessages.configured
    : creditPriceMessages.revisionPending
}
