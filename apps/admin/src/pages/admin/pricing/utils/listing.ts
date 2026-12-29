import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import type { components } from '@opengencanvas/contracts'
import { buildOffer, offerOptions, type OfferDraft } from './listing-rules'
import { listings as t } from '@/i18n/messages/listings'
type Change = components['schemas']['ListingChange']
export type Strategy = Change['strategy']
export function currentPrice(item: CreditPriceModel) {
  return item.price?.templateRevision === item.model.revision
}
export function canConvert(item: CreditPriceModel) {
  const cost = item.procurement
  return (
    !!cost?.tiers.length &&
    cost.templateRevision === item.model.revision &&
    cost.tiers.every(
      (tier) => tier.unit !== 'expression' && (tier.unit !== 'token' || item.model.kind === 'chat'),
    )
  )
}
export function listingGroup(item: CreditPriceModel) {
  if (item.provider === 'logical') return 'live'
  if (!item.enabled) return 'blocked'
  return item.listed ? 'live' : 'pending'
}
export function listingStatus(item: CreditPriceModel) {
  if (item.provider === 'logical') return t.route
  const group = listingGroup(item)
  if (group === 'blocked') return t.blocked
  if (group === 'pending') return t.ready
  return currentPrice(item) ? t.live : t.stale
}
export function preferredStrategy(items: CreditPriceModel[]): Strategy {
  if (items.every((item) => !item.listed && currentPrice(item))) return 'existing'
  if (items.every(canConvert)) return 'global'
  return 'manual'
}
export function listingChange(
  item: CreditPriceModel,
  strategy: Strategy,
  policyVersion: number,
  markup: string,
  draft: OfferDraft,
): Change {
  if (!item.channelVersion || !item.connectionVersion || item.listingVersion === undefined)
    throw new Error(t.staleSelection)
  return {
    modelId: item.model.id,
    channelVersion: item.channelVersion,
    connectionVersion: item.connectionVersion,
    templateRevision: item.model.revision,
    priceVersion: item.version,
    listingVersion: item.listingVersion,
    costVersion: item.procurement?.version ?? 0,
    policyVersion,
    strategy,
    ...(strategy === 'markup' ? { markup: markup.trim() } : {}),
    ...(strategy === 'manual' ? { rules: buildOffer(draft, offerOptions(item)) } : {}),
  }
}

// Keep the three actions in storage. One visible token price is enough when
// all three actions have exactly the same terms.
export function sharedChatRate(kind: string, tiers: readonly { action?: string }[]) {
  if (kind !== 'chat' || tiers.length !== 3) return false
  const actions = new Set(tiers.map((t) => t.action))
  return (
    ['inference', 'compaction', 'memory_extraction'].every((action) => actions.has(action)) &&
    new Set(tiers.map((tier) => JSON.stringify({ ...tier, action: undefined }))).size === 1
  )
}
