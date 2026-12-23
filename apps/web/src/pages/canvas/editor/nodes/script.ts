import type { NodePolicy } from './policy'
import { createScriptDocument, readScriptDocument } from '@/pages/canvas/editor/script/document'

export const scriptPolicy: NodePolicy = {
  type: 'script',
  defaultName: '脚本',
  outputPort: 'text',
  referencePort: 'prompt',
  acceptsInput: true,
  inputField: 'prompt',
  createData: () => ({ text: '', prompt: '', script: createScriptDocument() }),
  size: (node) => ({
    width: Math.max(760, node.size?.width ?? 860),
    height: Math.max(360, node.size?.height ?? 420),
  }),
  serialize: (node) => ({
    data: { text: '', prompt: '', script: node.data.script, scriptView: node.data.scriptView },
  }),
  restore: (node) => ({
    text: '',
    prompt: '',
    script: node.data.script,
    scriptAssets: node.scriptAssets,
    scriptView: node.data.scriptView,
  }),
  clipboard: (data) => {
    if (!data || typeof data !== 'object') return null
    const script = readScriptDocument((data as { script?: unknown }).script)
    return script ? { text: '', prompt: '', script: { ...script, draft: undefined } } : null
  },
}
