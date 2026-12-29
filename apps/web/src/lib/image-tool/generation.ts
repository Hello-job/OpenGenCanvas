import { isMediaTaskActionActive } from '@/lib/media/task-actions'
import { validProductSelection } from '@opengencanvas/client/lib/product-set/tools'
import { productPlatforms, productLanguages } from '@opengencanvas/client/lib/product-set/options'
import type {
  ImageToolInput,
  ImageToolTask,
  ImageToolReuse,
} from '@opengencanvas/client/types/image-tool'
import type { GenerationSettings, ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { modelIssues } from '@opengencanvas/client/lib/models/parameters'

export const imageToolTaskActive = (task: Pick<ImageToolTask, 'status' | 'mediaAction'>) =>
  isMediaTaskActionActive(task.mediaAction) ||
  ['queued', 'submitting', 'processing', 'saving'].includes(task.status)

export const imageToolStatus: Record<ImageToolTask['status'], string> = {
  queued: '等待生成',
  submitting: '提交中',
  processing: '生成中',
  saving: '保存中',
  succeeded: '已生成',
  failed: '生成失败',
  uncertain: '待核对',
}

function batchLimit(product: boolean, templateId: string | undefined) {
  if (templateId === 'image-resize' || templateId === 'image-translate') return 8
  return product ? 12 : 4
}

export function imageToolReuseSettings(input: ImageToolReuse): GenerationSettings {
  const parameters: GenerationSettings['parameters'] = {}
  for (const [key, value] of Object.entries(input.task.parameters)) {
    if (
      typeof value !== 'string' &&
      typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))
    )
      throw new Error('历史参数格式无效，未覆盖当前输入')
    parameters[key] = value
  }
  if (
    input.references.length !== input.task.inputAssetIds.length ||
    input.references.some((asset, index) => asset.id !== input.task.inputAssetIds[index]) ||
    !Number.isInteger(input.count) ||
    input.count < 1 ||
    input.count > batchLimit(!!input.task.productSet, input.task.imageTemplate?.id)
  )
    throw new Error('历史输入不完整，未覆盖当前输入')
  return {
    modelId: input.task.modelId,
    templateRevision: input.task.templateRevision,
    parameters,
    drafts: {},
  }
}

export function imageToolIssue(
  model: ModelTemplate | undefined,
  settings: GenerationSettings | undefined,
  prompt: string,
  referenceCount: number,
  effectivePrompt: string | number = prompt.trim(),
  requirePrompt = true,
) {
  if (settings && !model) return '原模型已停用或不可用，请重新选择模型'
  if (!model || !settings || !model.canGenerate) return '请选择可用模型'
  if (modelIssues(model, settings).includes('revision')) return '模型配置已更新，请重新选择模型'
  if (modelIssues(model, settings).length) return '参数组合不支持，请调整'
  if (requirePrompt && !prompt.trim()) return '请输入提示词'
  if (
    (typeof effectivePrompt === 'number' ? effectivePrompt : [...effectivePrompt].length) >
    (model.promptLimit || 10000)
  )
    return '提示词超过模型上限'
  if (referenceCount < (model.minImages ?? 0)) return `至少需要 ${model.minImages} 张参考图`
  if (referenceCount > Math.min(4, model.maxImages ?? 0))
    return `参考图最多 ${Math.min(4, model.maxImages ?? 0)} 张`
  return ''
}

// Recovery data is a draft, never an authorization or a reason to send a POST.
export function readImageToolPending(key: string, scopeId: string): ImageToolInput | null {
  const raw = sessionStorage.getItem(key)
  if (!raw) return null
  const value: unknown = JSON.parse(raw)
  if (!value || typeof value !== 'object') throw new Error('待核对请求格式无效')
  const input = value as ImageToolInput
  const product = input.productSet
  const validProduct =
    product === undefined ||
    (product !== null &&
      typeof product === 'object' &&
      productPlatforms.some(([key]) => key === product.platform) &&
      productLanguages.some(([key]) => key === product.language) &&
      validProductSelection(product) &&
      !input.style)
  const valid =
    validProduct &&
    (input.productToolVersion === undefined ||
      (product !== undefined &&
        Number.isInteger(input.productToolVersion) &&
        input.productToolVersion >= 0)) &&
    input.scopeId === scopeId &&
    typeof input.requestId === 'string' &&
    typeof input.modelId === 'string' &&
    typeof input.templateRevision === 'string' &&
    typeof input.prompt === 'string' &&
    (input.style === undefined ||
      (input.style !== null &&
        typeof input.style === 'object' &&
        typeof input.style.id === 'string' &&
        !!input.style.id &&
        typeof input.style.revision === 'string' &&
        !!input.style.revision)) &&
    Number.isInteger(input.count) &&
    input.count >= 1 &&
    input.count <= batchLimit(!!input.productSet, input.creation?.templateId) &&
    input.parameters &&
    typeof input.parameters === 'object' &&
    Array.isArray(input.inputAssetIds) &&
    input.inputAssetIds.every((id) => typeof id === 'string')
  if (!valid) throw new Error('待核对请求格式无效')
  return input
}
