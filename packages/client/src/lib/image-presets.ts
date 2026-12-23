export const remakePresets = [
  { id: 'collage-performance-mv', name: '舞台拼贴' },
  { id: 'fashion-scene-video-planner', name: '时装大片' },
  { id: 'poster-motion-generator', name: '几何字体海报' },
  { id: 'retro-collage-motion-film', name: '复古撞色' },
  { id: 'european-comic-animation', name: '街景漫画' },
  { id: 'character-reference', name: '人物多视图' },
  { id: 'handdrawn-product-poster-motion', name: '手绘海报' },
  { id: 'typography-product-tvc', name: '产品字体广告' },
  { id: 'paper-collage-explainer-generator', name: '剪纸拼贴' },
  { id: 'brand-visual-system-designer', name: '品牌视觉设计' },
  { id: 'material-propagation-poster', name: '材质海报' },
  { id: 'image-style-remix', name: '静物拼版' },
] as const

export const makeoverPresets = [
  { id: 'fashion-scene-video-planner', name: '时装造型' },
  { id: 'wedding-couple-video-maker', name: '婚礼造型' },
  { id: 'collage-performance-mv', name: '舞台妆造' },
  { id: 'micro-expression-video-generator', name: '自然裸妆' },
  { id: 'lip-product-ad-generator', name: '丝绒唇妆' },
  { id: 'chinese-style-short-drama-generator', name: '中式古装' },
  { id: 'wes-anderson-style-short-film-generator', name: '复古配色' },
  { id: 'costume-comedy-ad-generator', name: '戏剧服饰' },
] as const
export type RemakePreset = { readonly id: string; readonly name: string }
export const presetImage = (preset: RemakePreset) => `/skill-covers/mm-${preset.id}.webp`

export const posterPresets = remakePresets.filter(({ id }) =>
  [
    'poster-motion-generator',
    'handdrawn-product-poster-motion',
    'typography-product-tvc',
    'retro-collage-motion-film',
    'material-propagation-poster',
    'brand-visual-system-designer',
  ].includes(id),
)
