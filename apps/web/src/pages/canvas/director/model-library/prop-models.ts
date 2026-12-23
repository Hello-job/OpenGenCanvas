import type { DirectorPropModelId } from '@/types/director'

export type DirectorPropModelDefinition = {
  color: string
  id: DirectorPropModelId
  label: string
  spawnY: number
  visualScale?: number
}

export const directorPropModels: readonly DirectorPropModelDefinition[] = [
  {
    id: 'cube',
    label: '立方体',
    color: '#f59e0b',
    spawnY: 0.75,
    visualScale: 0.64,
  },
  {
    id: 'sphere',
    label: '球体',
    color: '#38bdf8',
    spawnY: 0.8,
    visualScale: 0.64,
  },
  {
    id: 'cylinder',
    label: '圆柱体',
    color: '#a78bfa',
    spawnY: 0.8,
    visualScale: 0.64,
  },
  { id: 'chair', label: '椅子', color: '#b77945', spawnY: 0 },
  { id: 'table', label: '桌子', color: '#9a6b43', spawnY: 0 },
  { id: 'sofa', label: '沙发', color: '#0ea5a4', spawnY: 0 },
  { id: 'crate', label: '木箱', color: '#a16207', spawnY: 0 },
  { id: 'floor-lamp', label: '落地灯', color: '#facc15', spawnY: 0 },
]

export function getDirectorPropModel(modelId?: DirectorPropModelId) {
  return directorPropModels.find((model) => model.id === modelId) ?? directorPropModels[0]
}
