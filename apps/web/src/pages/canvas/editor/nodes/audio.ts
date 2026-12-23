import type { NodePolicy } from './policy'
import { isRecord, readDraft, restoreDraft, serializeDraft } from './draft-data'
import { isAudioAsset } from '@/pages/canvas/editor/audio/assets'

export const audioPolicy: NodePolicy = {
  type: 'audio',
  defaultName: '音频',
  createData: () => ({ text: '', prompt: '', audio: { mode: 'tts', drafts: {} } }),
  outputPort: 'audio',
  referencePort: 'reference-video',
  inputField: 'prompt',
  modelKind: 'audio',
  acceptsInput: true,
  size: () => ({ width: 350, height: 132 }),
  serialize: (node, taskId) => ({
    data: {
      ...serializeDraft(node).data,
      audio: node.data.audio ?? { mode: 'tts', drafts: {} },
      ...(node.data.outputSelection ? { outputSelection: node.data.outputSelection } : {}),
      ...(isAudioAsset(node.data.result) ? { assetId: node.data.result.id } : {}),
    },
    ...(isAudioAsset(node.data.result) ? { result: node.data.result } : {}),
    ...(taskId ? { taskId } : {}),
  }),
  restore: (node) => ({
    ...restoreDraft(node),
    audio: node.data.audio ?? { mode: 'tts', drafts: {} },
    outputSelection: node.data.outputSelection,
    result: isAudioAsset(node.result) ? node.result : undefined,
  }),
  clipboard: (data, catalog) => {
    if (!isRecord(data)) return null
    const draft = readDraft({ text: '', prompt: '', ...data }, 'audio', catalog)
    if (!draft) return null
    draft.audio = { mode: 'tts', drafts: {} }
    if (isRecord(data.audio) && ['tts', 'music', 'soundEffect'].includes(String(data.audio.mode)))
      draft.audio.mode = data.audio.mode as 'tts' | 'music' | 'soundEffect'
    if (isRecord(data.audio) && data.audio.voiceId !== undefined) {
      if (
        draft.audio.mode !== 'tts' ||
        typeof data.audio.voiceId !== 'string' ||
        !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(data.audio.voiceId)
      )
        return null
      draft.audio.voiceId = data.audio.voiceId
    }
    if (isRecord(data.audio) && isRecord(data.audio.drafts)) {
      for (const mode of ['tts', 'music', 'soundEffect'] as const) {
        const value = data.audio.drafts[mode]
        if (value === undefined) continue
        if (mode === draft.audio.mode || !isRecord(value)) return null
        if (
          value.voiceId !== undefined &&
          (mode !== 'tts' ||
            typeof value.voiceId !== 'string' ||
            !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value.voiceId))
        )
          return null
        const inactive = readDraft({ text: '', ...value }, 'audio', catalog)
        if (!inactive) return null
        draft.audio.drafts[mode] = {
          prompt: inactive.prompt,
          promptParts: inactive.promptParts,
          generation: inactive.generation,
          ...(typeof value.voiceId === 'string' &&
          mode === 'tts' &&
          /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value.voiceId)
            ? { voiceId: value.voiceId }
            : {}),
        }
      }
    }
    if (!isRecord(data.result)) return draft
    const r = data.result
    if (
      (r.contentType !== 'audio/mpeg' && r.contentType !== 'audio/wav') ||
      typeof r.id !== 'string' ||
      !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(r.id) ||
      typeof r.byteSize !== 'number' ||
      r.byteSize <= 0 ||
      typeof r.createdAt !== 'string'
    )
      return null
    return {
      ...draft,
      result: {
        id: r.id,
        contentType: r.contentType,
        byteSize: r.byteSize,
        width: 0 as const,
        height: 0 as const,
        createdAt: r.createdAt,
        url: `/api/v1/audio-assets/${r.id}`,
      },
    }
  },
}
