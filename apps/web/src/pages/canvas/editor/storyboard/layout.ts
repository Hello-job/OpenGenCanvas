import type { CanvasNode } from '../document'
import type { SavedNode } from '@/types/canvas'

export type StoryboardGrid = NonNullable<SavedNode['data']['storyboard']>
export const storyboardRatios: StoryboardGrid['aspectRatio'][] = [
  '16:9',
  '9:16',
  '1:1',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
]
export function storyboardSize(grid: StoryboardGrid) {
  const [width, height] = grid.aspectRatio.split(':').map(Number)
  const cellHeight = (grid.cellWidth * height) / width
  return {
    width: grid.cellWidth * grid.columns,
    height: cellHeight * grid.rows,
    cellWidth: grid.cellWidth,
    cellHeight,
  }
}
export function defaultStoryboard(rows = 2, columns = 2): StoryboardGrid {
  return {
    rows,
    columns,
    aspectRatio: '16:9',
    cellWidth: 280,
    showNumbers: false,
    slots: Array<string | null>(rows * columns).fill(null),
  }
}
export function layoutStoryboard(group: CanvasNode, nodes: CanvasNode[]): CanvasNode[] {
  const grid = group.data.storyboard!
  const size = storyboardSize(grid)
  return nodes.map((node) => {
    if (node.id === group.id) return { ...group, size: { width: size.width, height: size.height } }
    const index = grid.slots.indexOf(node.id)
    if (index < 0) return node
    const position = {
      x: group.position.x + (index % grid.columns) * size.cellWidth,
      y: group.position.y + Math.floor(index / grid.columns) * size.cellHeight,
    }
    return node.position.x === position.x && node.position.y === position.y
      ? node
      : { ...node, position }
  })
}
