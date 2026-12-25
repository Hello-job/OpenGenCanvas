import { editorCardSize } from '../editor-card'
import type { NodePolicy } from './policy'
import { createDefaultDirectorDocument } from '@/pages/canvas/director/scene/defaults'
import { readDirectorDocument } from '@/pages/canvas/director/scene/document'
export const directorPolicy: NodePolicy = {
  type: 'director',
  defaultName: '3D 导演台',
  outputPort: 'director',
  referencePort: 'source-media',
  acceptsInput: true,
  inputField: 'prompt',
  createData: () => ({ text: '', prompt: '', director: createDefaultDirectorDocument() }),
  size: () => editorCardSize,
  serialize: (node) => ({
    data: { text: '', prompt: node.data.prompt, director: node.data.director },
  }),
  restore: (node) => ({
    text: '',
    prompt: node.data.prompt,
    director: node.data.director,
    directorAssets: node.directorAssets,
    directorModels: node.directorModels,
  }),
  clipboard: (data) => {
    if (!data || typeof data !== 'object') return null
    const director = readDirectorDocument((data as { director?: unknown }).director)
    const prompt = (data as { prompt?: unknown }).prompt
    if (!director) return null
    const { generation: _generation, ...copy } = director
    return { text: '', prompt: typeof prompt === 'string' ? prompt : '', director: copy }
  },
}
