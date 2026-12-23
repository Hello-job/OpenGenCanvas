import type { GatewayItem, Tier, PurchaseItem } from '../types'

export function canPriceReferenceImages(
  model: GatewayItem['model'],
  rule: { action?: string; unit: string },
) {
  return (
    model.kind === 'image' &&
    (model.maxImages ?? 0) > 0 &&
    rule.action === 'generation' &&
    rule.unit === 'request'
  )
}

export function priceUnits(
  item: Pick<GatewayItem, 'model' | 'tokenMetering'>,
  action: string | undefined,
): Exclude<Tier['unit'], 'expression'>[] {
  const units: Exclude<Tier['unit'], 'expression'>[] = ['request']
  if (item.model.kind === 'video' && item.model.fields.some((field) => field.key === 'duration')) {
    units.push('second')
  }
  if (item.model.audioMode === 'tts' && action === 'generation') units.push('kilochars')
  if (
    item.tokenMetering &&
    (item.model.kind === 'chat' || action === 'generation' || action === 'video_reference')
  ) {
    units.push('token')
  }
  return units
}

export const chargeMeterLabels: Record<PurchaseItem['meter'], string> = {
  request: '每次请求',
  second: '生成秒数',
  reference_seconds: '参考视频秒数',
  reference_floor_seconds: '输入加输出秒数（最低两倍输出）',
  reference_images: '参考图张数',
  characters: '输入字符数',
  kilochars: '每千字符',
}
