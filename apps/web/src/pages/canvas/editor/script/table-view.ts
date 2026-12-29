import type { components } from '@opengencanvas/contracts'
import { scriptDialogueText } from './document'
import type { ScriptAsset, ScriptDocument, ScriptShot } from '@/types/script'
export type ScriptTableView = Pick<
  components['schemas']['CanvasScriptView'],
  'hiddenColumns' | 'filters'
>
export type ScriptTableFilter = ScriptTableView['filters'][number]
export const scriptTableFields = [
  { key: 'duration', label: '时长' },
  { key: 'description', label: '画面描述' },
  { key: 'characters', label: '角色' },
  { key: 'scene', label: '场景' },
  { key: 'prop', label: '道具' },
  { key: 'referenceFrame', label: '参考帧' },
  { key: 'emotion', label: '情绪' },
  { key: 'shotSize', label: '景别' },
  { key: 'lighting', label: '光影氛围' },
  { key: 'dialogue', label: '对白·旁白' },
  { key: 'sound', label: '音效' },
  { key: 'bgm', label: '背景音乐' },
  { key: 'sfx', label: '拟音' },
  { key: 'camera', label: '运镜' },
  { key: 'imagePrompt', label: '图片提示词' },
  { key: 'videoPrompt', label: '视频提示词' },
] as const

function fieldValue(shot: ScriptShot, field: string, assets: Map<string, ScriptAsset>) {
  if (field === 'characters' || field === 'scene' || field === 'prop') {
    const kind = field === 'characters' ? 'character' : field
    return shot.assetIds
      .map((id) => assets.get(id))
      .filter((asset) => asset?.kind === kind)
      .map((asset) => asset!.name)
      .join('、')
  }
  if (field === 'dialogue') return scriptDialogueText(shot, [...assets.values()])
  if (field === 'referenceFrame') return shot.referenceFrame?.assetId ?? ''
  const column = scriptTableFields.find(({ key }) => key === field)
  if (!column || column.key === 'characters' || column.key === 'scene' || column.key === 'prop')
    return undefined
  return String(shot[column.key] ?? '')
}

export function filterScriptShots(doc: ScriptDocument, view: ScriptTableView): ScriptShot[] {
  const assets = new Map(doc.assets.map((asset) => [asset.id, asset]))
  return doc.shots.filter((shot) =>
    view.filters.every((filter) => {
      const query = filter.value.trim()
      if (!query) return true
      const actual = fieldValue(shot, filter.field, assets)
      if (actual === undefined) return false
      switch (filter.operator) {
        case 'contains':
          return actual.toLowerCase().includes(query.toLowerCase())
        case 'equals':
          return actual.toLowerCase() === query.toLowerCase()
        case 'gt':
        case 'lt': {
          if (!actual.trim()) return false
          const left = Number(actual)
          const right = Number(query)
          if (!Number.isFinite(left) || !Number.isFinite(right)) return false
          return filter.operator === 'gt' ? left > right : left < right
        }
      }
    }),
  )
}
