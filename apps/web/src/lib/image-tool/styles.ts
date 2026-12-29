import { isRegionEditPrompt, regionInstructions } from './edit-regions'
import { templatePrefix } from '@opengencanvas/client/lib/image-creations/templates'
import { productShotLabel } from '@opengencanvas/client/lib/product-set/tools'
import type { ImageStyle, ImageToolTask } from '@opengencanvas/client/types/image-tool'

export const imageStyleCategories = [
  ['all', '全部'],
  ['photography', '摄影'],
  ['illustration', '插画'],
  ['painting', '绘画'],
  ['3d', '3D'],
  ['design', '设计'],
] as const

export function imageStylePromptLength(prompt: string, style?: ImageStyle) {
  return [...prompt.trim()].length + (style?.promptOverhead ?? 0)
}

export function imageStyleIssue(style: ImageStyle | undefined, catalog: ImageStyle[] | undefined) {
  if (!style) return ''
  if (!catalog) return '风格库尚未读取，请重新载入'
  const current = catalog.find((item) => item.id === style.id)
  if (!current) return '原风格已不可用，请重新选择风格'
  if (current.revision !== style.revision) return '风格已更新，请重新选择风格'
  return ''
}

export function imageToolUserPrompt(task: ImageToolTask) {
  if (task.userPrompt !== undefined) return task.userPrompt
  const prefix = templatePrefix(task.imageTemplate, task.imageTemplate?.values)
  return task.productSet || prefix ? '' : task.prompt
}

export const imageToolTitle = (task: ImageToolTask) => {
  const prompt = imageToolUserPrompt(task)
  if (isRegionEditPrompt(prompt)) return regionInstructions(prompt)
  return (
    prompt ||
    (task.productSet
      ? `${productShotLabel(task.productSet.shot)} · ${task.productSet.index}/${task.productSet.total}`
      : task.prompt)
  )
}
