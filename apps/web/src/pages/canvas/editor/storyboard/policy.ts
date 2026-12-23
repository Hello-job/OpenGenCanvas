import type { NodePolicy } from '../nodes/policy'
import { isRecord } from '../nodes/draft-data'
import { defaultStoryboard, storyboardRatios, storyboardSize, type StoryboardGrid } from './layout'
export const storyboardPolicy: NodePolicy = {
  type: 'storyboard',
  defaultName: '分镜组',
  createData: () => ({ text: '', prompt: '', storyboard: defaultStoryboard() }),
  outputPort: 'image',
  referencePort: 'reference-image',
  acceptsInput: false,
  inputField: 'prompt',
  size: (node) => {
    const { width, height } = storyboardSize(node.data.storyboard ?? defaultStoryboard())
    return { width, height }
  },
  serialize: (node) => ({
    data: { text: '', prompt: '', storyboard: structuredClone(node.data.storyboard!) },
  }),
  restore: (node) => ({ text: '', prompt: '', storyboard: node.data.storyboard }),
  clipboard: (data) => {
    if (!isRecord(data) || !isRecord(data.storyboard)) return null
    const g = data.storyboard
    if (
      !Number.isInteger(g.rows) ||
      !Number.isInteger(g.columns) ||
      Number(g.rows) < 1 ||
      Number(g.rows) > 5 ||
      Number(g.columns) < 1 ||
      Number(g.columns) > 5 ||
      !storyboardRatios.some((r) => r === g.aspectRatio) ||
      typeof g.cellWidth !== 'number' ||
      !Number.isFinite(g.cellWidth) ||
      g.cellWidth < 100 ||
      g.cellWidth > 600 ||
      typeof g.showNumbers !== 'boolean' ||
      !Array.isArray(g.slots) ||
      g.slots.length !== Number(g.rows) * Number(g.columns) ||
      !g.slots.every((id) => id === null || typeof id === 'string')
    )
      return null
    return { text: '', prompt: '', storyboard: structuredClone(g) as StoryboardGrid }
  },
}
