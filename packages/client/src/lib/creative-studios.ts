import { productTools, type ProductTool } from './product-set/tools'
import { shortcutResourceId } from './tool-catalog'
export const studioSkills = {
  drama: 'mm-short-drama-screenwriter',
  marketing: 'mm-ecommerce-visual-creator',
  'commerce-drama': 'mm-short-drama-production',
} as const
export function studioSkill(value: unknown) {
  return Object.values(studioSkills).find((id) => id === value)
}
export function studioSearch(search: Record<string, unknown>): {
  scopeId?: string
  project?: string
  tool?: ProductTool
} {
  return {
    scopeId: typeof search.scopeId === 'string' ? search.scopeId : undefined,
    project: shortcutResourceId(search.project),
    tool: productTools.find((t) => t.id === search.tool)?.id,
  }
}
