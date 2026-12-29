import type { VideoToolInput, VideoToolReuse } from '@/types/video-tool'
import { imageToolIssue } from '@/lib/image-tool/generation'
import type { GenerationSettings, ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export function videoToolIssue(
  model: ModelTemplate | undefined,
  settings: GenerationSettings | undefined,
  prompt: string,
  images: number,
  videos: number,
  requirePrompt = true,
) {
  const issue = imageToolIssue(model, settings, prompt, images, undefined, requirePrompt)
  if (issue) return issue
  if (videos < (model?.minVideos ?? 0)) return '请添加参考视频'
  if (videos > Math.min(1, model?.maxVideos ?? 0)) return '当前模型不支持此参考视频'
  return ''
}

export function videoToolReuseSettings(input: VideoToolReuse): GenerationSettings {
  const parameters: GenerationSettings['parameters'] = {}
  for (const [key, value] of Object.entries(input.task.parameters)) {
    if (
      typeof value !== 'string' &&
      typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))
    )
      throw new Error('历史参数格式无效')
    parameters[key] = value
  }
  for (const [assets, ids] of [
    [input.references, input.task.inputAssetIds],
    [input.videoReferences, input.task.inputVideoAssetIds ?? []],
    [input.audioReferences ?? [], input.task.inputAudioAssetIds ?? []],
  ] as const) {
    if (assets.length !== ids.length || assets.some((asset, index) => asset.id !== ids[index]))
      throw new Error('历史输入不完整，未覆盖当前输入')
  }
  return {
    modelId: input.task.modelId,
    templateRevision: input.task.templateRevision,
    parameters,
    drafts: {},
  }
}

// A stored draft is never a reason to send a billable POST on mount.
export function readVideoToolPending(key: string, scopeId: string): VideoToolInput | null {
  const raw = sessionStorage.getItem(key)
  if (!raw) return null
  const value: unknown = JSON.parse(raw)
  if (!value || typeof value !== 'object') throw new Error('待核对请求格式无效')
  const input = value as VideoToolInput
  if (
    input.scopeId !== scopeId ||
    (input.videoMode !== undefined &&
      input.videoMode !== 'reference' &&
      input.videoMode !== 'edit' &&
      input.videoMode !== 'extend') ||
    typeof input.requestId !== 'string' ||
    typeof input.modelId !== 'string' ||
    typeof input.templateRevision !== 'string' ||
    typeof input.prompt !== 'string' ||
    !input.parameters ||
    typeof input.parameters !== 'object' ||
    Array.isArray(input.parameters) ||
    !Array.isArray(input.inputAssetIds) ||
    input.inputAssetIds.length > 4 ||
    !input.inputAssetIds.every((id) => typeof id === 'string') ||
    !Array.isArray(input.inputVideoAssetIds) ||
    input.inputVideoAssetIds.length > 1 ||
    !input.inputVideoAssetIds.every((id) => typeof id === 'string') ||
    (input.inputAudioAssetIds !== undefined &&
      (!Array.isArray(input.inputAudioAssetIds) ||
        input.inputAudioAssetIds.length > 1 ||
        !input.inputAudioAssetIds.every((id) => typeof id === 'string')))
  )
    throw new Error('待核对请求格式无效')
  return input
}
