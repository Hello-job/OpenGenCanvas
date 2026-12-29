import type { ProductSetSelection, ImageToolTask } from '@opengencanvas/client/types/image-tool'
import {
  defaultProductSet,
  productShotTypes,
  selectableShots,
} from '@opengencanvas/client/lib/product-set/options'

export type ProductTool = NonNullable<ProductSetSelection['tool']>
export const productTools = [
  { id: 'product-set', name: '商品套图', path: '/tools/product-set', skill: 'ecommerce-image' },
  {
    id: 'detail-page',
    name: 'A+/详情页',
    path: '/tools/detail-page',
    skill: 'ecommerce-detail-page',
  },
  {
    id: 'hot-seller-replicate',
    name: '爆款复刻',
    path: '/tools/hot-seller-replicate',
    skill: 'ecommerce-replicate',
  },
  {
    id: 'product-retouch',
    name: '产品精修',
    path: '/tools/product-retouch',
    skill: 'ecommerce-retouch',
  },
  {
    id: 'product-recolor',
    name: '产品换色',
    path: '/tools/product-recolor',
    skill: 'ecommerce-recolor',
  },
] as const
export const detailModules = [
  ['hero', '首屏主视觉'],
  ['core', '核心卖点图'],
  ['usageScene', '使用场景图'],
  ['multiAngle', '多角度图'],
  ['brandStory', '品牌故事图'],
  ['comparison', '效果对比图'],
  ['process', '工艺制作图'],
  ['size', '尺寸尺码图'],
  ['specs', '规格/参数表'],
  ['accessories', '配件/赠品图'],
  ['series', '系列展示图'],
  ['ingredients', '商品成分图'],
  ['afterSales', '售后保障图'],
  ['usageAdvice', '使用建议图'],
] as const
export const retouchOptions = [
  ['gloss', '增强产品光泽'],
  ['blemish', '修复划痕瑕疵'],
  ['clarity', '提升整体清晰度'],
  ['color', '色彩校正'],
  ['perspective', '修正透视变形'],
] as const
export function productToolDefaults(tool: ProductTool): ProductSetSelection {
  if (tool === 'product-set') return { ...defaultProductSet }
  const base: ProductSetSelection = {
    tool,
    platform: 'amazon',
    language: 'en',
    mode: 'custom',
    white: 0,
    scene: 0,
    selling: 0,
    detail: 0,
  }
  switch (tool) {
    case 'detail-page':
      return { ...base, layout: 'aplus-web', modules: ['hero', 'core', 'usageScene', 'multiAngle'] }
    case 'hot-seller-replicate':
      return { ...base, replication: 'high' }
    case 'product-retouch':
      return { ...base, optimizations: ['gloss'] }
    case 'product-recolor':
      return { ...base, targetColor: '#FF0000', region: '商品主体' }
  }
}
export function productShotLabel(shot: string) {
  return (
    [
      ...productShotTypes,
      ...detailModules,
      ...selectableShots,
      ['replica', '爆款复刻'],
      ['retouch', '产品精修'],
      ['recolor', '产品换色'],
    ].find(([key]) => key === shot)?.[1] ?? '商品图'
  )
}
export function productSelectionFromTask(task: ImageToolTask): ProductSetSelection {
  if (!task.productSet) throw new Error('套图输入不完整')
  const {
    batchId: _batch,
    shot: _shot,
    index: _index,
    total: _total,
    revision: _revision,
    configurationVersion: _configuration,
    ...selection
  } = task.productSet
  return selection
}

export function validProductSelection(value: unknown): value is ProductSetSelection {
  if (!value || typeof value !== 'object') return false
  const c = value as ProductSetSelection
  const tool = c.tool ?? 'product-set'
  if (c.mode === 'types') {
    const selected = c.shotTypes
    return (
      tool === 'product-set' &&
      Array.isArray(selected) &&
      selected.length > 0 &&
      new Set(selected).size === selected.length &&
      selected.every((kind) => selectableShots.some(([key]) => key === kind)) &&
      productShotTypes.every(([key]) => c[key] === 0)
    )
  }
  if (c.shotTypes?.length) return false
  if (!productTools.some((item) => item.id === tool) || !['smart', 'custom'].includes(c.mode))
    return false
  if (!productShotTypes.every(([key]) => Number.isInteger(c[key]) && c[key] >= 0 && c[key] <= 6))
    return false
  switch (tool) {
    case 'product-set':
      return c.white >= 1 && c.white + c.scene + c.selling + c.detail <= 12
    case 'detail-page':
      return (
        c.mode === 'custom' &&
        Array.isArray(c.modules) &&
        c.modules.length > 0 &&
        c.modules.length <= 12 &&
        c.modules[0] === 'hero' &&
        new Set(c.modules).size === c.modules.length &&
        c.modules.every((key) => detailModules.some(([id]) => id === key)) &&
        ['aplus-web', 'aplus-mobile', 'aplus', 'detail'].includes(c.layout ?? '')
      )
    case 'hot-seller-replicate':
      return (
        ['style', 'high'].includes(c.replication ?? '') &&
        typeof c.referenceAssetId === 'string' &&
        !!c.referenceAssetId
      )
    case 'product-retouch':
      return (
        Array.isArray(c.optimizations) &&
        c.optimizations.length > 0 &&
        c.optimizations.every((key) => retouchOptions.some(([id]) => id === key))
      )
    case 'product-recolor':
      return (
        /^#[0-9a-fA-F]{6}$/.test(c.targetColor ?? '') &&
        typeof c.region === 'string' &&
        !!c.region.trim() &&
        c.region.length <= 120
      )
  }
  return false
}

export function closestProductRatio(
  options: { value: string | number | boolean }[],
  width: number,
  height: number,
) {
  const auto = options.find((option) => option.value === 'auto' || option.value === 'Auto')
  if (auto) return auto.value
  if (width <= 0 || height <= 0) return undefined
  return options
    .flatMap((option) => {
      if (typeof option.value !== 'string') return []
      const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(option.value)
      if (!match || Number(match[2]) <= 0) return []
      return [
        {
          value: option.value,
          distance: Math.abs(Math.log(Number(match[1]) / Number(match[2]) / (width / height))),
        },
      ]
    })
    .sort((a, b) => a.distance - b.distance)[0]?.value
}
