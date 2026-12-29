import { videoGeneratorMessages as messages } from '@/i18n/messages/video-generator'
import type { GenerationSettings, ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type { VideoAsset } from '@/types/video-tool'
export const remakeModes = [
  {
    id: 'subject',
    name: '主体替换',
    video: '待替换主体的视频',
    image: '替换主体图片',
    instruction: '使用输入图片替换参考视频中的主体，保留参考视频的动作、构图和镜头节奏。',
  },
  {
    id: 'motion',
    name: '动作模仿',
    video: '动作参考视频',
    image: '主体图片',
    instruction: '让输入图片中的主体模仿参考视频中的动作，跟随其动作节奏与镜头运动。',
  },
  {
    id: 'creative',
    name: '创意复刻',
    video: '创意参考视频',
    image: '商品、角色或物品',
    instruction: '以输入图片中的主体重新演绎参考视频的创意和分镜，保留其叙事节奏。',
  },
] as const
export type RemakeMode = (typeof remakeModes)[number]
export type VideoMark = { time: number; x: number; y: number }
export function videoEditInstruction(mark: VideoMark) {
  return `编辑参考视频。从 ${mark.time.toFixed(2)} 秒画面中横向 ${mark.x}%、纵向 ${mark.y}% 标记的位置识别并跟踪要修改的对象。\n`
}

export const continuationInstruction =
  '从参考视频最后一帧继续生成后续镜头，延续主体、动作方向、光线与构图。仅输出新片段，不重播原视频。'

export type GenerationWorkflow = 'edit' | 'remake' | 'extend'
export function supportsVideoWorkflow(model: ModelTemplate, workflow?: GenerationWorkflow) {
  if (model.kind !== 'video' || !model.canGenerate) return false
  if (!workflow) return true
  if (!model.maxVideos) return false
  if (workflow === 'remake')
    return !!model.maxImages && !!model.videoTaskModes?.includes('reference')
  if (workflow === 'edit' && model.supportsVideoRetake) return true
  return !!model.videoTaskModes?.includes(workflow)
}

export function videoTaskMode(
  model: ModelTemplate | undefined,
  workflow?: GenerationWorkflow,
  remake?: RemakeMode['id'],
) {
  if (workflow === 'extend' && model?.videoTaskModes?.includes('extend')) return 'extend' as const
  if (
    (workflow === 'edit' || (workflow === 'remake' && remake === 'subject')) &&
    model?.videoTaskModes?.includes('edit')
  )
    return 'edit' as const
}

// The estimate uses the source duration for edits. Only the server translates
// that value to the provider's automatic duration at dispatch.
export function videoTaskSettings(
  draft: GenerationSettings | undefined,
  mode: ReturnType<typeof videoTaskMode>,
  durationMs?: number,
): GenerationSettings | undefined {
  if (!draft || !mode) return draft
  const parameters = { ...draft.parameters, ratio: 'adaptive' }
  return {
    ...draft,
    parameters:
      mode === 'edit' && durationMs
        ? { ...parameters, duration: Math.ceil(durationMs / 1000) }
        : parameters,
  }
}

export function videoTaskFields(
  model: ModelTemplate | undefined,
  mode: ReturnType<typeof videoTaskMode>,
) {
  const fields = model?.fields ?? []
  return mode
    ? fields.filter(({ key }) => key !== 'ratio' && (mode !== 'edit' || key !== 'duration'))
    : fields
}

export function sourceVideoIssue(
  model: ModelTemplate | undefined,
  source: VideoAsset | undefined,
  mode?: ReturnType<typeof videoTaskMode>,
) {
  if (!source || !model) return ''
  const ms = source.durationMs ?? 0
  if (model.supportsVideoRetake && ms && (ms < 2000 || ms > 10000)) return messages.editRange
  if (!model.videoTaskModes?.length) return ''
  if (mode === 'edit' && (ms < 4000 || ms > 30000)) return messages.nativeEditRange
  if (ms && (ms < 2000 || ms > 30000)) return messages.referenceRange
  return ''
}
export function videoWorkflowIssue(
  workflow: GenerationWorkflow | undefined,
  hasModel: boolean,
  source: VideoAsset | undefined,
  images: number,
  mark: VideoMark | undefined,
  prompt: string,
) {
  if (!workflow) return ''
  if (!hasModel) return '当前空间没有支持所需参考素材的视频模型'
  if (!source) return '请添加参考视频'
  if (workflow === 'remake') {
    const duration = source.durationMs ?? 0
    if (duration < 4000 || duration > 30000) return '参考视频时长须为 4–30 秒'
    if (!images) return '请添加主体图片'
  }
  if (workflow === 'edit' && !mark) return '请标记要编辑的画面位置'
  if (workflow === 'edit' && !prompt.trim()) return '请输入修改要求'
  return ''
}
