import labels from './tool-labels.json'

export function imageToolLabel(id: string, values: Record<string, string | number> = {}) {
  const label = labels[id as keyof typeof labels] ?? id
  return label.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token))
}
