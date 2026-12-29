import { productToolDefaults } from '@opengencanvas/client/lib/product-set/tools'
import { catalogSearch } from '@opengencanvas/client/lib/tool-catalog'
import type { ProductSetSelection } from '@opengencanvas/client/types/image-tool'
import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'

export type ReplicaPreset = keyof typeof copy.replicas

export function replicaSearch(
  search: Record<string, unknown>,
): ReturnType<typeof catalogSearch> & { preset?: ReplicaPreset } {
  const preset = (Object.keys(copy.replicas) as ReplicaPreset[]).find((id) => id === search.preset)
  return preset ? { ...catalogSearch(search), preset } : catalogSearch(search)
}

export function replicaSelection(preset: ReplicaPreset): ProductSetSelection {
  return {
    ...productToolDefaults('hot-seller-replicate'),
    platform: 'taobao',
    language: preset === 'product-swap' ? 'none' : 'zh',
  }
}

export function replicaPrompt(preset: ReplicaPreset, prompt: string) {
  return [copy.replicas[preset].direction, prompt.trim()].filter(Boolean).join('\n')
}

export function readReplicaPrompt(preset: ReplicaPreset, value: string) {
  const direction = copy.replicas[preset].direction
  if (value === direction) return ''
  return value.startsWith(direction + '\n') ? value.slice(direction.length + 1) : value
}

export function productReferenceIds(products: { id: string }[], scene?: { id: string }) {
  const ids = products.map((product) => product.id)
  if (scene) ids.push(scene.id)
  return ids
}
