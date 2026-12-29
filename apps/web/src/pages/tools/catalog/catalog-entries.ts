import {
  imageShortcuts,
  videoWorkflows,
  dedicatedImageTools,
  type CatalogGroup,
} from '@opengencanvas/client/lib/tool-catalog'
import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { marketingToolMessages as marketing } from '@/i18n/messages/marketing-tools'
import { catalogMessages as copy, utilityNames } from '@/i18n/messages/tool-catalog'

const utilities = [
  ['connect', '精选', 'mm-app-ui-flow-motion'],
  ['video-translate', '视频', 'mm-short-drama-multilingual-dubbing'],
  ['director', '镜头与动态', 'mm-director-stage'],
  ['render', '镜头与动态', 'mm-blender-product-film'],
] as const

export type CatalogUtility = (typeof utilities)[number][0]
export const findUtility = (value: unknown) => utilities.find(([id]) => id === value)?.[0]

const campaigns = [
  ['commerce-drama', 'mm-costume-comedy-ad-generator'],
  ['product-photography', 'mm-ecommerce-visual-creator'],
  ['product-ad', 'mm-3d-product-commercial'],
] as const
const replicas = [
  ['poster-remake', 'mm-material-propagation-poster'],
  ['product-swap', 'mm-match-cut-product-ads'],
] as const

const entries = [
  {
    id: 'image-generate',
    name: copy.imageGenerate,
    path: '/tools/image-generator',
    entry: 'catalog',
    cover: '/tool-covers/image-generate.webp',
    category: '图片',
  },
  ...dedicatedImageTools.map(
    (tool) => ({ ...tool, cover: `/tool-covers/${tool.id}.webp`, category: '图片' }) as const,
  ),
  {
    id: 'video-generate',
    name: copy.videoGenerate,
    path: '/tools/video-generator',
    cover: '/tool-covers/video-generate.webp',
    category: '视频',
  },
  {
    id: 'video-editor',
    name: copy.videoEditor,
    path: '/tools/video-editor',
    cover: '/skill-covers/mm-editable-product-motion-films.webp',
    category: '视频',
  },
  {
    id: 'digital-human',
    name: copy.avatar,
    path: '/workbench',
    mode: 'digitalHuman',
    cover: '/tool-covers/digital-human.webp',
    category: '视频',
  },
  ...videoWorkflows.map(
    (tool) =>
      ({ ...tool, workflow: tool.id, path: '/tools/video-generator', category: '视频' }) as const,
  ),
  ...imageShortcuts.map((tool) => ({ ...tool, path: '/ai-tools', shortcut: tool.id }) as const),
  {
    id: 'smart-edit',
    name: copy.smartEdit,
    path: '/ai-tools',
    shortcut: 'studio',
    cover: '/tool-covers/smart-edit.webp',
    category: '精选',
  },
  ...productTools.map(
    (tool) => ({ ...tool, cover: `/tool-covers/${tool.id}.webp`, category: '营销与商品' }) as const,
  ),
  ...utilities.map(
    ([id, category, art]) =>
      ({
        id,
        utility: id,
        name: utilityNames[id],
        path: '/ai-tools',
        cover: `/skill-covers/${art}.webp`,
        category,
      }) as const,
  ),
  ...campaigns.map(
    ([preset, art]) =>
      ({
        id: preset,
        preset,
        path: '/marketing-studio',
        name: marketing.presets[preset].title,
        cover: `/skill-covers/${art}.webp`,
        category: marketing.category,
      }) as const,
  ),
  ...replicas.map(
    ([preset, art]) =>
      ({
        id: preset,
        preset,
        path: '/tools/hot-seller-replicate',
        name: marketing.replicas[preset].title,
        cover: `/skill-covers/${art}.webp`,
        category: marketing.category,
      }) as const,
  ),
] as const
type Entry = (typeof entries)[number]
const byId = new Map(entries.map((t) => [t.id, t]))
const picks = ['remake', 'smart-edit', 'enhance', 'retake', 'reverse', 'connect'] as const
const preferred = {
  精选: picks,
  视频: ['video-generate', 'edit', 'digital-human', 'extend', 'reframe', 'video-translate'],
  图片: [
    'image-generate',
    'studio',
    'image-remake',
    'repaint',
    'cutout',
    'erase',
    'expand',
    'image-makeover',
    'layers',
    'image-resize',
    'image-translate',
  ],
  营销与商品: [
    'commerce-drama',
    'product-set',
    'product-photography',
    'product-ad',
    'poster-remake',
    'product-swap',
  ],
  镜头与动态: ['multi-angle', 'lighting', 'panorama', 'director', 'render'],
} as const satisfies Record<Exclude<CatalogGroup, '全部'>, readonly Entry['id'][]>

export function catalogEntries(group: Exclude<CatalogGroup, '全部'>, compact = false, all = false) {
  const ids: readonly Entry['id'][] = compact
    ? [
        ...picks,
        'image-remake',
        'product-set',
        'image-makeover',
        'image-resize',
        'cutout',
        'crop',
        'lighting',
      ]
    : preferred[group]
  const primary = ids.map((id) => byId.get(id)!)
  if (group === '精选') return primary
  return [
    ...primary,
    ...entries.filter(
      (t) =>
        t.category === group && !ids.includes(t.id) && (!all || !picks.some((p) => p === t.id)),
    ),
  ]
}
