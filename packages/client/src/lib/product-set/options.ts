import type { ProductSetSelection } from '@opengencanvas/client/types/image-tool'

export const productPlatforms: [ProductSetSelection['platform'], string][] = [
  ['amazon', '亚马逊'],
  ['taobao', '淘宝天猫'],
  ['1688', '1688'],
  ['temu', 'Temu'],
  ['tiktok', 'TikTok Shop'],
  ['pdd', '拼多多'],
  ['douyin', '抖音电商'],
  ['ozon', 'OZON'],
  ['independent', '独立站'],
  ['shopee', 'Shopee'],
  ['alibaba', '阿里国际站'],
  ['aliexpress', '速卖通'],
  ['shein', 'SHEIN'],
  ['jd', '京东'],
  ['mercado', '美客多'],
  ['coupang', 'Coupang'],
  ['wayfair', 'Wayfair'],
  ['lazada', 'Lazada'],
  ['ebay', 'eBay'],
]
export const productLanguages: [ProductSetSelection['language'], string][] = [
  ['en', '英文'],
  ['zh', '简体中文'],
  ['ja', '日文'],
  ['ko', '韩文'],
  ['de', '德文'],
  ['fr', '法文'],
  ['es', '西班牙文'],
  ['pt', '葡萄牙文'],
  ['ru', '俄文'],
  ['ar', '阿拉伯文'],
  ['none', '不添加文字'],
]
export const productShotTypes = [
  ['white', '白底图'],
  ['scene', '场景图'],
  ['selling', '卖点图'],
  ['detail', '细节图'],
] as const
export const defaultProductSet: ProductSetSelection = {
  platform: 'amazon',
  language: 'en',
  mode: 'smart',
  white: 1,
  scene: 2,
  selling: 2,
  detail: 2,
}

export const selectableShots = [
  ['white', '白底图'],
  ['poster', '产品海报'],
  ['photography', '商品摄影'],
  ['scene', '场景展示'],
  ['detail', '细节特写'],
  ['ingredients', '成分解析'],
  ['comparison', '效果对比'],
  ['size', '尺寸'],
  ['specs', '规格表'],
] as const

export function selectShotTypes(selection: ProductSetSelection): ProductSetSelection {
  return { ...selection, mode: 'types', white: 0, scene: 0, selling: 0, detail: 0, shotTypes: [] }
}
