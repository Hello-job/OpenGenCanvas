import type { CanvasNodeGenerationBatch } from '@/types/canvas'
import type { MediaAsset } from '@/types/media'

type HistoryEntry = { version: CanvasNodeGenerationBatch; asset: MediaAsset }
export type NodeHistoryGroup = {
  id: string
  version: CanvasNodeGenerationBatch
  entries: HistoryEntry[]
}

export function resolveHistorySelection(
  versions: CanvasNodeGenerationBatch[],
  assetId: string | undefined,
) {
  const groups: NodeHistoryGroup[] = []
  let singles: NodeHistoryGroup | undefined
  for (const version of versions) {
    const entries = version.assets.map((asset) => ({ version, asset }))
    if (entries.length === 1) {
      if (!singles) {
        singles = { id: 'single-results', version, entries: [] }
        groups.push(singles)
      }
      singles.entries.push(...entries)
    } else {
      groups.push({ id: version.taskId, version, entries })
    }
  }
  const group =
    groups.find((item) => item.entries.some(({ asset }) => asset.id === assetId)) ?? groups[0]
  const entries = group?.entries ?? []
  const activeIndex = Math.max(
    0,
    entries.findIndex(({ asset }) => asset.id === assetId),
  )
  return { groups, group, entries, activeIndex, entry: entries[activeIndex] }
}
