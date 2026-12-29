import type { components } from '@opengencanvas/contracts'
import { isRecord } from '@/pages/canvas/editor/nodes/draft-data'

export type ImageRecipe = components['schemas']['CanvasImageRecipe']
export type ImageRecipeId = ImageRecipe['id']
export const recipeLabels = {
  blocking_storyboard: '调度故事板',
  short_storyboard: '故事板',
  storyboard_25_grid: '25宫格连贯分镜',
  story_pitch_four_grid: '剧情推演四宫格',
  image_projection_after_3s: '画面推演-3秒后',
  image_projection_before_5s: '画面推演-5秒前',
  portrait: '人像质感调节',
  cinematic_light_correction: '电影级光影校正',
  spherical_panorama: '720° 全景',
  multi_camera_nine_grid: '多机位九宫格',
  character_three_view_generation: '角色三视图',
  character_face_three_view: '角色脸部三视图',
  character_design_sheet: '角色设定图',
  scene_design_sheet: '场景设定图',
  product_three_view: '产品设定图',
  custom: '自定义',
  emotion: '表情调整',
  enhance: '增强',
  erase: '消除',
  repaint: '重绘',
  lighting: '打光',
  'multi-angle': '多角度',
  expand: '扩图',
  cutout: '抠图',
  layers: '分层',
  'layer-redraw': '图层重绘',
} satisfies Record<ImageRecipeId, string>

export const presetGroups = [
  {
    label: '分镜叙事',
    ids: [
      'blocking_storyboard',
      'short_storyboard',
      'storyboard_25_grid',
      'story_pitch_four_grid',
      'image_projection_after_3s',
      'image_projection_before_5s',
    ],
  },
  { label: '质感调节', ids: ['portrait', 'cinematic_light_correction'] },
  { label: '空间与机位', ids: ['spherical_panorama', 'multi_camera_nine_grid'] },
  {
    label: '设定图',
    ids: [
      'character_three_view_generation',
      'character_face_three_view',
      'character_design_sheet',
      'scene_design_sheet',
      'product_three_view',
    ],
  },
] as const

export const portraitGroups = [
  ['personSceneFusion', '人景融合', { light: '轻度对齐', natural: '自然融合', deep: '深度融合' }],
  ['lightingFusion', '光影融合', { soft: '柔和补光', natural: '自然匹配', atmosphere: '氛围强化' }],
  ['skin', '皮肤', { clear: '清透修饰', natural: '自然肤质', real: '真实肌理' }],
  ['texture', '纹理', { soft: '柔和纹理', natural: '自然纹理', grain: '颗粒质感' }],
  ['sharpness', '锐度', { soft: '柔焦', standard: '标准清晰', high: '高清锐化' }],
] as const

export function pickRecipe(id: ImageRecipeId, current?: ImageRecipe): ImageRecipe {
  return {
    id,
    ...(current?.output ? { output: current.output } : {}),
    ...(current?.camera ? { camera: current.camera } : {}),
    ...(id === 'portrait'
      ? {
          options: {
            personSceneFusion: 'deep',
            lightingFusion: 'natural',
            skin: 'natural',
            texture: 'natural',
            sharpness: 'standard',
          },
        }
      : {}),
  }
}

export function markedImagePrompt(recipe: ImageRecipe | undefined, prompt: string) {
  if (
    recipe?.id === 'custom' &&
    recipe.camera?.enabled === false &&
    !recipe.output &&
    !recipe.style &&
    !prompt.trim()
  )
    return ''
  return recipe ? `[ImageTool:v1:${recipe.id}]\n${prompt.trim()}`.trim() : prompt.trim()
}

export function isImageRecipe(value: unknown): value is ImageRecipe {
  if (!isRecord(value) || typeof value.id !== 'string' || !Object.hasOwn(recipeLabels, value.id))
    return false
  if (
    value.options !== undefined &&
    (!isRecord(value.options) || Object.values(value.options).some((v) => typeof v !== 'string'))
  )
    return false
  if (
    value.camera !== undefined &&
    (!isRecord(value.camera) ||
      (value.camera.enabled !== undefined && typeof value.camera.enabled !== 'boolean') ||
      !['body', 'lens', 'focal', 'aperture'].every(
        (k) => typeof (value.camera as Record<string, unknown>)[k] === 'string',
      ))
  )
    return false
  if (
    value.faces !== undefined &&
    (!Array.isArray(value.faces) ||
      value.faces.length > 12 ||
      value.faces.some(
        (f) =>
          !isRecord(f) ||
          !Array.isArray(f.box) ||
          f.box.length !== 4 ||
          !f.box.every(Number.isInteger),
      ))
  )
    return false
  return true
}

export function presetRatio(id: ImageRecipeId, sourceRatio: number) {
  if (id === 'spherical_panorama') return 2
  if (
    [
      'portrait',
      'character_three_view_generation',
      'character_face_three_view',
      'character_design_sheet',
      'emotion',
    ].includes(id)
  )
    return sourceRatio
  return 16 / 9
}
