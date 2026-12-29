import type { components } from '@opengencanvas/contracts'
import { validValue, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { closestProductRatio } from '@opengencanvas/client/lib/product-set/tools'

export {
  dedicatedImageTools,
  type DedicatedImageTool,
} from '@opengencanvas/client/lib/tool-catalog'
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
export function resizeParameter(model: ModelTemplate | undefined, width: number, height: number) {
  const ratioField = model?.fields.find((f) => f.key === 'ratio')
  if (ratioField?.kind === 'choices') {
    const options = ratioField.options.filter(
      (o) => typeof o.value === 'string' && o.value.includes(':'),
    )
    const ratio = closestProductRatio(options, width, height)
    if (typeof ratio === 'string') return { ratio }
  }
  const sizeField = model?.fields.find((f) => f.key === 'size')
  if (sizeField?.kind !== 'choices') return
  const exact = `${width}x${height}`
  if (validValue(sizeField, exact)) return { size: exact }

  // Match the composition first, then choose the closest pixel count for that frame.
  // The server crops and scales the archived output to the requested dimensions.
  const preset = sizeField.options
    .flatMap(({ value }) => {
      if (typeof value !== 'string' || !/^[1-9]\d{0,3}x[1-9]\d{0,3}$/.test(value)) return []
      const [w, h] = value.split('x').map(Number)
      return [
        {
          size: value,
          aspect: Math.abs(Math.log(w / h / (width / height))),
          area: Math.abs(Math.log((w * h) / (width * height))),
        },
      ]
    })
    .sort((a, b) => a.aspect - b.aspect || a.area - b.area)[0]
  if (preset) return { size: preset.size }
}

export function targetParameters(
  parameters: components['schemas']['ImageToolInput']['parameters'],
  target?: AdaptationTarget,
) {
  if (target?.size) return { ...parameters, size: target.size }
  if (target?.ratio) return { ...parameters, ratio: target.ratio }
  return parameters
}

export function targetLabel(t: AdaptationTarget) {
  return t.language ?? `${t.width} × ${t.height}`
}

export function resolveTargets(targets: AdaptationTarget[], model: ModelTemplate | undefined) {
  return targets.map((target) => {
    const { width, height } = target
    if (!width || !height) return target
    // Rebuild the selector when switching between ratio- and size-based models.
    return { width, height, ...resizeParameter(model, width, height) }
  })
}
