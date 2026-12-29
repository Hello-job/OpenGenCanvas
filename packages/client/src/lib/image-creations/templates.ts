import type { ImageTemplate } from '@opengencanvas/client/types/image-creations'

export const templateCategories = [
  ['all', '全部'],
  ['ecommerce', '电商'],
  ['poster', '海报'],
  ['photography', '摄影'],
  ['social', '社交'],
] as const
export function templateValues(template: ImageTemplate, values: Record<string, string> = {}) {
  return Object.fromEntries(
    (template.variables ?? []).map((field) => [field.key, values[field.key] ?? field.defaultValue]),
  )
}
export function templatePrefix(
  template: ImageTemplate | undefined,
  values?: Record<string, string>,
) {
  if (!template) return ''
  const resolved = templateValues(template, values)
  return template.prompt.replace(
    /\{\{([a-z][a-z0-9_]{0,31})\}\}/g,
    (_, key: string) => resolved[key] ?? '',
  )
}
export function templateVariableIssue(template?: ImageTemplate, values?: Record<string, string>) {
  if (!template) return ''
  const resolved = templateValues(template, values)
  for (const field of template.variables ?? []) {
    const value = resolved[field.key]
    if (field.required && !value.trim()) return `请填写${field.label}`
    if (field.options.length && value && !field.options.includes(value))
      return `请重新选择${field.label}`
  }
  return ''
}
