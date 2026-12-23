import { isMediaTaskActionActive } from '@/lib/media/task-actions'
import { apiErrorMessage } from '@openmera/client/services/api/auth'
import type { CreditEstimateInput } from '@openmera/client/types/credits'
import { cinemaDirections } from '@/pages/canvas/editor/cinema-look'
import { markedImagePrompt, type ImageRecipe } from './recipes/catalog'
import type { CanvasDocument } from '../document'
import {
  getModel,
  modelIssues,
  supportsVariant,
  type ModelTemplate,
} from '@openmera/client/lib/models/parameters'
import type { ImageTask, ImageTaskInput } from '@openmera/client/types/image-generation'

export type CanvasMediaQuote = {
  id: string
  expiresAt?: string
  scopeId: string
  input: ReturnType<typeof imageInput>
}

export function canvasEstimateRequest(
  scopeId: string,
  draft: ReturnType<typeof imageInput>,
  single: boolean,
): CreditEstimateInput {
  const {
    modelId,
    templateRevision,
    parameters,
    prompt,
    inputAssetIds,
    inputVideoAssetIds,
    imageOperation,
  } = draft
  // The model fixes the audio mode. A library voice, operation or recipe needs fields
  // outside CreditQuoteInput, so these drafts keep their read-only estimate.
  const bind = single && !!prompt && !draft.voiceId && !draft.imageRecipe && !imageOperation
  return {
    input: {
      scopeId,
      modelId,
      templateRevision,
      parameters,
      prompt,
      inputAssetIds,
      inputVideoAssetIds,
      action: imageOperation?.kind,
    },
    referenceCount: inputAssetIds.length,
    ...(bind ? { bindQuote: true } : {}),
  }
}

export const isActiveTask = (task?: ImageTask) =>
  !!task &&
  (['queued', 'submitting', 'processing', 'saving'].includes(task.status) ||
    isMediaTaskActionActive(task.mediaAction))

export const taskLabel = (task: ImageTask) => {
  switch (task.status) {
    case 'queued':
      return '排队中'
    case 'submitting':
      return '提交中'
    case 'processing':
      return `生成中 ${task.progress}%`
    case 'saving':
      return '保存素材中'
    case 'succeeded':
      return '已完成'
    case 'uncertain':
      return '结果待确认'
    case 'failed':
      return '生成失败'
  }
}

const taskErrorReasons = new Map([
  ['submission_unconfirmed', '未收到可确认的生成响应'],
  ['generation_timeout', '等待生成结果超时'],
  ['upstream_request_timeout', '生成请求超时'],
  ['upstream_invalid_response', '生成服务返回的结果格式异常'],
  ['upstream_service_error', '生成服务内部出错'],
  ['upstream_endpoint_not_found', '生成服务找不到指定的模型或接口'],
  ['upstream_unavailable', '生成服务未能正常响应'],
  ['generation_unavailable', '生成服务暂时不可用'],
  ['upstream_unauthorized', '生成渠道鉴权失败，请联系管理员'],
  ['upstream_insufficient_balance', '生成渠道余额不足，请联系管理员'],
  ['upstream_rate_limited', '生成服务请求过多，已限流'],
  ['upstream_invalid_input', '生成服务拒绝了请求参数'],
  ['upstream_generation_failed', '生成服务报告任务失败'],
  ['upstream_content_rejected', '生成内容未通过安全审核'],
  ['upstream_task_unknown', '生成服务还未确认任务状态'],
  ['image_task_lookup_unavailable', '生成服务未返回可查询的任务编号'],
  ['media_recovery_timeout', '查询原任务超时'],
  ['audio_archive_unconfirmed', '语音已返回，归档结果待核对'],
  ['invalid_audio_outputs', '生成服务返回的音频格式无效或内容不完整'],
  ['model_encryption_unavailable', '无法读取生成渠道配置，请联系管理员'],
  ['outbound_address_blocked', '生成服务地址被拦截，请联系管理员'],
  ['outbound_dns_failed', '无法解析生成服务的地址，请联系管理员'],
  ['outbound_fake_ip', '生成服务的地址解析异常，请联系管理员'],
])

export function taskErrorMessage(task: ImageTask) {
  const reason = taskErrorReasons.get(task.errorCode)
  if (task.status === 'uncertain') return reason ?? '暂未取得具体原因'
  return reason ?? (task.errorCode ? apiErrorMessage(task.errorCode) : '')
}

export function imageInput(
  document: CanvasDocument,
  catalog: ModelTemplate[],
  id: string,
  mode: 'estimate' | 'generate' = 'generate',
  styleReferenceAssetIds: readonly string[] = [],
): Omit<ImageTaskInput, 'requestId'> {
  const node = document.nodes.find((n) => n.id === id)
  if (node?.data.layerComposition) throw new Error('请先合成分层图片')
  const settings = node?.data.generation
  const model = getModel(settings?.modelId, catalog)
  if (
    !node ||
    (node.type !== 'image' && node.type !== 'video' && node.type !== 'audio') ||
    model?.kind !== node.type ||
    !model.canGenerate ||
    !settings
  )
    throw new Error(
      model?.unavailableReason ||
        `请选择可生成的${node?.type === 'audio' ? '音频' : node?.type === 'video' ? '视频' : '图片'}模型`,
    )
  if (node.type === 'audio' && model.audioMode !== (node.data.audio?.mode ?? 'tts'))
    throw new Error('模型不支持当前音频模式')
  const issues = modelIssues(model, settings)
  if (issues.includes('combination')) throw new Error('当前参数组合暂无可用渠道')
  if (issues.length) throw new Error('请重新选择模型并检查参数')
  const linkedStyles = document.edges
    .filter((e) => e.target === id && !e.derived)
    .flatMap((e) => document.nodes.find((n) => n.id === e.source)?.data.imageStyle ?? [])
  if (linkedStyles.length > 1 || (linkedStyles.length && node.type !== 'image'))
    throw new Error('每个图片节点仅支持一个风格引用')
  const recipe: ImageRecipe | undefined = linkedStyles.length
    ? {
        ...node.data.imageRecipe,
        id: node.data.imageRecipe?.id ?? 'custom',
        style: linkedStyles[0],
      }
    : (node.data.imageRecipe ?? (node.data.repaint ? { id: 'repaint' } : undefined))
  const recipeInput = recipe ? { imageRecipe: recipe } : {}
  if (node.data.imageOperation) {
    const op = node.data.imageOperation
    if (node.type !== 'image' || !model.imageOperations?.includes(op.kind))
      throw new Error('该模型不支持此图片操作')
    const incoming = document.edges.filter((edge) => edge.target === id && !edge.derived)
    if (
      incoming.length !== 1 ||
      document.nodes.find((source) => source.id === incoming[0].source)?.data.result?.id !==
        op.sourceAssetId ||
      document.nodes.find((source) => source.id === incoming[0].source)?.data.layerComposition
    )
      throw new Error('原图引用已改变，请重新打开工具')
    if ((!node.data.prompt.trim() && !recipe) || [...node.data.prompt.trim()].length > 10000)
      throw new Error('请检查提示词')
    return {
      nodeId: id,
      modelId: model.id,
      templateRevision: settings.templateRevision,
      ...recipeInput,
      prompt: markedImagePrompt(recipe, node.data.prompt),
      parameters: { ...settings.parameters },
      inputAssetIds: [op.sourceAssetId],
      imageOperation: structuredClone(op),
    }
  }
  if (node.type === 'image' && node.data.repaint) {
    const prompt = markedImagePrompt(recipe, node.data.prompt)
    if ([...prompt].length > 10000) throw new Error('重绘提示词过长')
    return {
      nodeId: id,
      modelId: model.id,
      templateRevision: settings.templateRevision,
      ...recipeInput,
      prompt,
      parameters: { ...settings.parameters },
      inputAssetIds: [node.data.repaint.inputAssetId],
    }
  }
  const text: string[] = [],
    inputAssetIds: string[] = [],
    inputVideoAssetIds: string[] = []
  for (const edge of [...document.edges]
    .filter((e) => e.target === id && !e.derived)
    .sort((a, b) => a.order - b.order)) {
    const source = document.nodes.find((n) => n.id === edge.source)
    if (source?.data.layerComposition) throw new Error('请先合成引用的分层图片')
    if (source?.data.imageStyle) continue
    if (source?.type === 'text') {
      if (source.data.text.trim()) text.push(source.data.text.trim())
    } else if (source?.type === 'image' && source.data.result)
      inputAssetIds.push(source.data.result.id)
    else if (
      node.type === 'video' &&
      source?.type === 'video' &&
      source.data.result?.contentType === 'video/mp4'
    )
      inputVideoAssetIds.push(source.data.result.id)
    else throw new Error('引用节点尚无可用素材')
  }
  if (node.data.prompt.trim()) text.push(node.data.prompt.trim())
  text.push(...cinemaDirections(node.data.cinemaLook))
  const prompt = markedImagePrompt(recipe, text.join('\n\n'))
  if (!prompt && (mode === 'generate' || node.type === 'audio')) throw new Error('请输入提示词')
  if ([...prompt].length > (model.promptLimit ?? 10000))
    throw new Error(`提示词最多 ${model.promptLimit ?? 10000} 字`)
  const unique = [...new Set([...inputAssetIds, ...styleReferenceAssetIds])]
  const max = model.maxImages ?? 0
  if (unique.length > max)
    throw new Error(max === 0 ? '该模型不支持参考图' : `最多引用 ${max} 张图片`)
  if (unique.length < (model.minImages ?? 0)) throw new Error('该模型需要参考图')
  const videos = [...new Set(inputVideoAssetIds)]
  if (videos.length < (model.minVideos ?? 0)) throw new Error('该模型需要参考视频')
  if (!supportsVariant(model, settings.parameters, unique.length, videos.length))
    throw new Error('当前参数和参考素材组合暂无可用渠道')
  if (videos.length > (model.maxVideos ?? 0)) throw new Error('该模型不支持这些视频输入')
  return {
    ...(node.type === 'audio'
      ? {
          audioMode: node.data.audio?.mode ?? 'tts',
          ...(node.data.audio?.voiceId ? { voiceId: node.data.audio.voiceId } : {}),
        }
      : {}),
    ...recipeInput,
    ...(videos.length ? { inputVideoAssetIds: videos } : {}),
    nodeId: id,
    modelId: model.id,
    templateRevision: settings.templateRevision,
    prompt,
    parameters: { ...settings.parameters },
    inputAssetIds: unique,
  }
}
