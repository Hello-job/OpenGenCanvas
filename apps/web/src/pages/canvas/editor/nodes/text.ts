import type { NodePolicy } from './policy'
import { readDraft, isRecord } from './draft-data'
import { readTextClipboard, textColorPattern, textDataFits } from './text-document'

export const textPolicy: NodePolicy = {
  type: 'text',
  createData: () => ({ text: '', prompt: '' }),
  outputPort: 'text',
  referencePort: 'prompt',
  defaultName: '文本节点',
  inputField: 'text',
  acceptsInput: false,
  size: (node) => node.size ?? { width: 350, height: 180 },
  serialize: ({ data: { text, prompt, richText, textColor, imageStyle, imageAnalysis } }) => ({
    data: {
      text,
      prompt,
      imageStyle,
      imageAnalysis,
      ...(richText && { richText }),
      ...(textColor && { textColor }),
    },
  }),
  restore: ({ data: { text, prompt, richText, textColor, imageStyle, imageAnalysis } }) => ({
    text,
    prompt,
    richText,
    textColor,
    imageStyle,
    imageAnalysis,
  }),
  clipboard: (data, catalog) => {
    const draft = readDraft(data, undefined, catalog)
    if (!draft || !data || typeof data !== 'object') return null
    const richText = 'richText' in data ? readTextClipboard(data.richText, draft.text) : undefined
    const color = 'textColor' in data ? data.textColor : undefined
    const textColor = typeof color === 'string' && textColorPattern.test(color) ? color : undefined
    if ('imageStyle' in data && data.imageStyle !== undefined) {
      const style = data.imageStyle
      if (
        !isRecord(style) ||
        typeof style.id !== 'string' ||
        !style.id ||
        style.id.length > 128 ||
        typeof style.revision !== 'string' ||
        !/^[a-f0-9]{64}$/.test(style.revision)
      )
        return null
      draft.imageStyle = { id: style.id, revision: style.revision }
    }
    const result = { ...draft, richText, textColor }
    return textDataFits(result) ? result : null
  },
}
