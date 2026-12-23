import type { components } from '@openmera/contracts'
import type { ModelTemplate } from '@openmera/client/lib/models/parameters'
import { closestProductRatio } from '@openmera/client/lib/product-set/tools'

export { dedicatedImageTools, type DedicatedImageTool } from '@openmera/client/lib/tool-catalog'
export type AdaptationTarget = components['schemas']['ImageAdaptationTarget']
export const translationLanguages = [
  '中文',
  '英文',
  '日语',
  '韩语',
  '西班牙语（墨西哥）',
  '德语',
  '法语',
  '葡萄牙语（巴西）',
  '泰语',
  '印尼语',
  '越南语',
  '马来语',
  '阿拉伯语',
  '西班牙语（西班牙）',
  '葡萄牙语（葡萄牙）',
]
export const imageSizes = [
  [1200, 1200, '1:1'],
  [1200, 1600, '3:4'],
  [1080, 1920, '9:16'],
  [1920, 1080, '16:9'],
  [1600, 1200, '4:3'],
  [3024, 1296, '21:9'],
  [1200, 1800, '2:3'],
  [1800, 1200, '3:2'],
] as const
export function targetRatio(model: ModelTemplate | undefined, width: number, height: number) {
  const field = model?.fields.find((f) => f.key === 'ratio' && f.kind === 'choices')
  if (field?.kind !== 'choices') return
  const options = field.options.filter((o) => typeof o.value === 'string' && o.value.includes(':'))
  const value = closestProductRatio(options, width, height)
  return typeof value === 'string' ? value : undefined
}

export function targetLabel(t: AdaptationTarget) {
  return t.language ?? `${t.width} × ${t.height}`
}

export function resolveTargets(targets: AdaptationTarget[], model: ModelTemplate | undefined) {
  return targets.map((t) =>
    t.width && t.height ? { ...t, ratio: targetRatio(model, t.width, t.height) } : t,
  )
}
