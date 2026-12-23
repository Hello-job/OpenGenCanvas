export const catalogGroups = ['全部', '精选', '视频', '图片', '营销与商品', '镜头与动态'] as const
export type CatalogGroup = (typeof catalogGroups)[number]

export function catalogSearch(search: Record<string, unknown>): {
  scopeId?: string
  category?: CatalogGroup
} {
  return {
    scopeId: typeof search.scopeId === 'string' ? search.scopeId : undefined,
    category: catalogGroups.find((group) => group === search.category),
  }
}

export const imageShortcuts = [
  {
    id: 'studio',
    name: '图片编辑',
    cover: '/tool-covers/image-edit.webp',
    example: '/skill-covers/mm-image-multiref.webp',
    category: '图片',
  },
  {
    id: 'enhance',
    name: '智能超清',
    cover: '/tool-covers/enhance.webp',
    example: '/tool-examples/landscape-low-resolution.webp',
    category: '图片',
  },
  {
    id: 'reverse',
    name: '提示词反推',
    cover: '/tool-covers/reverse.webp',
    example: '/skill-covers/mm-film-reference-prompt-writer.webp',
    category: '图片',
  },
  {
    id: 'repaint',
    name: '局部重绘',
    cover: '/tool-covers/repaint.webp',
    example: '/skill-covers/mm-image-style-remix.webp',
    category: '图片',
  },
  {
    id: 'cutout',
    name: '图片去背景',
    cover: '/tool-covers/cutout.webp',
    example: '/tool-examples/camera-original.webp',
    category: '图片',
  },
  {
    id: 'erase',
    name: '消除笔',
    cover: '/tool-covers/erase.webp',
    example: '/skill-covers/mm-architecture-flythrough-video.webp',
    category: '图片',
  },
  {
    id: 'expand',
    name: '扩图',
    cover: '/tool-covers/expand.webp',
    example: '/skill-covers/mm-cinematic-environment-design.webp',
    category: '图片',
  },
  {
    id: 'layers',
    name: '图层分离',
    cover: '/tool-covers/layers.webp',
    example: '/skill-covers/mm-paper-collage-explainer-generator.webp',
    category: '图片',
  },
  {
    id: 'crop',
    name: '图片裁剪',
    cover: '/tool-covers/crop.webp',
    example: '/skill-covers/mm-fashion-scene-video-planner.webp',
    category: '图片',
  },
  {
    id: 'grid-split',
    name: '宫格切分',
    cover: '/tool-covers/grid-split.webp',
    example: '/tool-examples/nine-frames.webp',
    category: '图片',
  },
  {
    id: 'portrait',
    name: '人像质感调节',
    cover: '/tool-covers/portrait.webp',
    example: '/skill-covers/mm-wedding-couple-video-maker.webp',
    category: '图片',
  },
  {
    id: 'emotion',
    name: '表情调整',
    cover: '/tool-covers/emotion.webp',
    example: '/skill-covers/mm-micro-expression-video-generator.webp',
    category: '图片',
  },
  {
    id: 'annotation',
    name: '图片标注',
    cover: '/tool-covers/annotation.webp',
    example: '/skill-covers/mm-shot-by-shot-study.webp',
    category: '图片',
  },
  {
    id: 'sheets',
    name: '九宫格与设定图',
    cover: '/tool-covers/sheets.webp',
    example: '/skill-covers/mm-character-reference.webp',
    category: '图片',
  },
  {
    id: 'multi-angle',
    name: '图片多角度',
    cover: '/tool-covers/multi-angle.webp',
    example: '/skill-covers/mm-coordinate-camera-control-designer.webp',
    category: '镜头与动态',
  },
  {
    id: 'lighting',
    name: '智能打光',
    cover: '/tool-covers/lighting.webp',
    example: '/skill-covers/mm-image-relight-editor.webp',
    category: '镜头与动态',
  },
  {
    id: 'panorama',
    name: '720全景图',
    cover: '/tool-covers/panorama.webp',
    example: '/skill-covers/mm-architecture-flythrough-video.webp',
    category: '镜头与动态',
  },
] as const
export type ImageShortcut = (typeof imageShortcuts)[number]
export const findImageShortcut = (id: unknown) => imageShortcuts.find((tool) => tool.id === id)

export function shortcutResourceId(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : undefined
}

export const videoWorkflows = [
  { id: 'remake', name: '视频复刻', cover: '/tool-covers/video-remake.webp' },
  { id: 'retake', name: '视频局部重拍', cover: '/tool-covers/video-retake.webp' },
  { id: 'edit', name: '视频编辑', cover: '/tool-covers/video-edit.webp' },
  { id: 'extend', name: '视频延长', cover: '/tool-covers/video-extend.webp' },
  {
    id: 'reframe',
    name: '视频改画幅',
    cover: '/tool-covers/video-reframe.webp',
  },
  { id: 'trim', name: '视频裁剪', cover: '/tool-covers/video-trim.webp' },
  { id: 'frame', name: '视频截帧', cover: '/tool-covers/video-frame.webp' },
] as const
export type VideoWorkflow = (typeof videoWorkflows)[number]['id']
export const findVideoWorkflow = (id: unknown) => videoWorkflows.find((tool) => tool.id === id)

export const dedicatedImageTools = [
  {
    id: 'image-remake',
    name: '图片复刻',
    path: '/tools/image-remake',
    cover: '/skill-covers/mm-collage-performance-mv.webp',
  },
  {
    id: 'image-makeover',
    name: '妆造焕新',
    path: '/tools/image-makeover',
    cover: '/skill-covers/mm-fashion-scene-video-planner.webp',
  },
  {
    id: 'image-translate',
    name: '图片翻译',
    path: '/tools/image-translate',
    cover: '/skill-covers/mm-poster-motion-generator.webp',
  },
  {
    id: 'image-resize',
    name: '图片多尺寸',
    path: '/tools/image-resize',
    cover: '/skill-covers/mm-material-propagation-poster.webp',
  },
] as const

export type DedicatedImageTool = (typeof dedicatedImageTools)[number]['id']
