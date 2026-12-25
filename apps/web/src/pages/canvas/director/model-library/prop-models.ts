import type { DirectorPropModelId, DirectorVector3 } from '@/types/director'
import catalog from './prop-catalog.json'

const CLAY_COLOR = '#b7b7b7'

export type DirectorPropModelDefinition = {
  category: string
  categoryLabel?: string
  thumbnailUrl?: string
  parts?: number
  glbUrl?: string
  color: string
  id: DirectorPropModelId
  label: string
  spawnY: number
  visualScale?: number | DirectorVector3
}

const builtins: readonly DirectorPropModelDefinition[] = [
  {
    id: 'cube',
    category: 'shapes',
    label: '正方体',
    color: CLAY_COLOR,
    spawnY: 0.5,
  },
  {
    id: 'cone',
    category: 'shapes',
    label: '圆锥',
    color: CLAY_COLOR,
    spawnY: 0.55,
  },
  {
    id: 'cylinder',
    category: 'shapes',
    label: '圆柱体',
    color: CLAY_COLOR,
    spawnY: 0.5,
  },
  {
    id: 'capsule',
    category: 'shapes',
    label: '胶囊体',
    color: CLAY_COLOR,
    spawnY: 0.75,
  },
  {
    id: 'sphere',
    category: 'shapes',
    label: '球体',
    color: CLAY_COLOR,
    spawnY: 0.55,
  },
  {
    id: 'chair',
    category: 'furniture',
    label: '椅子',
    color: CLAY_COLOR,
    spawnY: 0,
    visualScale: 0.4,
  },
  {
    id: 'table',
    category: 'furniture',
    label: '桌子',
    color: CLAY_COLOR,
    spawnY: 0,
    visualScale: 0.5,
  },
  {
    id: 'sofa',
    category: 'furniture',
    label: '沙发',
    color: CLAY_COLOR,
    spawnY: 0,
    visualScale: [0.69, 0.5, 0.7],
  },
  {
    id: 'crate',
    category: 'decor',
    label: '木箱',
    color: CLAY_COLOR,
    spawnY: 0,
    visualScale: 0.5,
  },
  {
    id: 'floor-lamp',
    category: 'decor',
    label: '落地灯',
    color: CLAY_COLOR,
    spawnY: 0,
    visualScale: 0.62,
  },
]

// Only this shipped manifest supplies paths. A canvas stores just category/id.
const library: DirectorPropModelDefinition[] = catalog.map(({ id, name, category, bytes }) => ({
  id: id as DirectorPropModelId,
  category: id.split('/')[0],
  categoryLabel: category,
  label: name,
  glbUrl: '/director-assets/props/' + id + '.glb',
  thumbnailUrl: '/director-assets/props/' + id + '.png',
  parts: bytes > 100 * 1024 * 1024 ? 2 : 1,
  spawnY: 0,
  color: '#ffffff',
}))
export const directorPropModels: readonly DirectorPropModelDefinition[] = [
  ...builtins.filter((m) => m.category === 'shapes'),
  ...library,
  ...builtins.filter((m) => m.category !== 'shapes'),
]
const byId = new Map(directorPropModels.map((m) => [m.id, m]))
export function getDirectorPropModel(id?: DirectorPropModelId) {
  return (id && byId.get(id)) || builtins[0]
}
