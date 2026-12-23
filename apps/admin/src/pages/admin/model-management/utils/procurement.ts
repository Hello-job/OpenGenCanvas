import type { GatewayItem } from '@/pages/admin/metering/types'

export function missingCost(item: Pick<GatewayItem, 'model' | 'procurement' | 'provider'>) {
  return (
    item.provider !== 'logical' &&
    (!item.procurement?.tiers.length || item.procurement.templateRevision !== item.model.revision)
  )
}
