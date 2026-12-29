import { skillSeries } from '@opengencanvas/client/i18n/messages/creative-skills'
import type { CreativeSkill } from '@opengencanvas/client/types/agent'

export const skillCategories = [
  { value: 'general', label: '通用' },
  { value: 'drama', label: '短剧漫剧' },
  { value: 'film', label: '专业影视' },
  { value: 'animation', label: '动画' },
  { value: 'ecommerce', label: '电商' },
  ...skillSeries.map(([value, label]) => ({ value, label })),
] as const

export function skillCategoryLabel(category: CreativeSkill['category']) {
  return skillCategories.find((item) => item.value === category)?.label ?? '通用'
}
