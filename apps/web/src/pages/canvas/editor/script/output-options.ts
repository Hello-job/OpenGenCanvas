import type { CanvasDocument, CanvasNode } from '@/pages/canvas/editor/document'
import {
  modelIssues,
  validValue,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import {
  scriptAssetMedia,
  scriptCharacterMedia,
  scriptPromptState,
  scriptReferenceFrame,
} from './document'
import { scriptStructuredPrompt, scriptOutputAssetIds } from './output-prompt'
import { scriptAssetReferencingShots } from './asset-edits'
import { scriptMediaVersions } from './versions'
import type { ScriptOutputOptions } from './outputs'

export function scriptOutputEligibility(
  source: CanvasNode,
  current: CanvasDocument,
  kind: 'image' | 'video',
  model: ModelTemplate | undefined,
  options: ScriptOutputOptions = {},
) {
  const doc = source.data.script!
  const selected = new Set(options.shotIds ?? doc.shots.map((shot) => shot.id))
  const shots = doc.shots.flatMap((shot, index) => {
    if (!selected.has(shot.id)) return []
    const duration = options.durations?.[shot.id] ?? shot.duration
    const prompt =
      options.promptMode === 'structured'
        ? scriptStructuredPrompt(doc, { ...shot, duration }, kind, options.style ?? doc.style)
        : kind === 'image'
          ? shot.imagePrompt
          : shot.videoPrompt
    const errors: string[] = [],
      warnings: string[] = []
    if (!shot.description.trim()) errors.push('请填写画面描述')
    if (!prompt.trim()) errors.push(`尚无${kind === 'image' ? '图片' : '视频'}提示词`)
    if (options.promptMode !== 'structured' && scriptPromptState(shot, kind) === 'generating')
      errors.push('提示词正在生成')
    if (options.promptMode !== 'structured' && scriptPromptState(shot, kind) === 'stale')
      warnings.push('提示词与当前镜头内容可能不一致')
    const versionId = kind === 'video' ? options.imageVersionIds?.[shot.id] : undefined
    const version = versionId
      ? scriptMediaVersions(source, current.nodes, shot.id, 'image').find(
          (item) => item.id === versionId,
        )
      : undefined
    const references = new Set<string>()
    if (versionId) {
      if (!version?.media) errors.push('指定的图片版本不可用')
      else references.add(version.media.id)
    } else {
      if (shot.referenceFrame) {
        const media = scriptReferenceFrame(shot, current.nodes, source.data.scriptAssets)
        if (media) references.add(media.id)
        else errors.push('参考帧不可用')
      }
      for (const id of scriptOutputAssetIds(doc, shot, prompt)) {
        const asset = doc.assets.find((item) => item.id === id)
        if (!asset) {
          errors.push('资产引用已失效')
          continue
        }
        const media = scriptCharacterMedia(shot, asset, current.nodes, source.data.scriptAssets)
        if (media) references.add(media.id)
        else if (options.promptMode === 'structured' && kind === 'image')
          warnings.push(`「${asset.name}」尚无参考图，将使用文字描述`)
        else errors.push(`「${asset.name}」尚无参考图`)
      }
    }
    if (model) {
      if (model.kind !== kind || !model.canGenerate)
        errors.push(model.unavailableReason || '模型不可用')
      if (references.size < (model.minImages ?? 0)) errors.push('模型需要更多参考图')
      if (references.size > (model.maxImages ?? 0))
        errors.push(`模型最多支持 ${model.maxImages ?? 0} 张参考图`)
      if ((model.minVideos ?? 0) > 0) errors.push('模型需要参考视频，此输出路径仅提供图片')
      if (kind === 'video') {
        const field = model.fields.find((item) => item.key === 'duration')
        if (
          !Number.isFinite(duration) ||
          duration < 1 ||
          duration > 60 ||
          (field && !validValue(field, duration))
        )
          errors.push(`模型不支持 ${duration} 秒时长`)
      }
      if (options.settings) {
        const settings = {
          ...options.settings,
          parameters: {
            ...options.settings.parameters,
            ...(kind === 'video' && model.fields.some((field) => field.key === 'duration')
              ? { duration }
              : {}),
          },
        }
        const issues = modelIssues(model, settings)
        if (settings.modelId !== model.id || issues.length)
          errors.push(
            issues.includes('revision')
              ? '模型版本已改变，请重新选择模型'
              : '模型参数组合不支持，请调整',
          )
      }
    }
    return [
      {
        id: shot.id,
        number: index + 1,
        referenceCount: references.size,
        referenceAssetIds: [...references],
        duration,
        errors,
        warnings,
      },
    ]
  })
  const errors = shots.flatMap((shot) =>
    shot.errors.map((error) => `镜头 ${shot.number}：${error}`),
  )
  if (kind === 'video' && shots.some((shot) => !options.imageVersionIds?.[shot.id])) {
    const missing = doc.assets.filter((asset) => {
      if (scriptAssetMedia(asset, current.nodes, source.data.scriptAssets)) return false
      if (asset.kind !== 'character') return true
      const referenced = scriptAssetReferencingShots(doc, asset.id)
      return (
        !referenced.length ||
        referenced.some(
          (shot) => !scriptCharacterMedia(shot, asset, current.nodes, source.data.scriptAssets),
        )
      )
    })
    if (missing.length)
      errors.unshift(`请先准备全部资产参考图：${missing.map((asset) => asset.name).join('、')}`)
  }
  if (!model) errors.unshift('请选择模型')
  if (!selected.size) errors.unshift('请选择镜头')
  if (shots.length !== selected.size) errors.unshift('选择的镜头已改变，请重新选择')
  const warnings = shots.flatMap((shot) =>
    shot.warnings.map((warning) => `镜头 ${shot.number}：${warning}`),
  )
  return { shots, errors, warnings, compatible: !errors.length }
}

// Capability filtering excludes impossible reference shapes. Invalid duration or
// stale parameters remain editable and are reported by the final preflight.
export function compatibleScriptOutputModels(
  source: CanvasNode,
  current: CanvasDocument,
  kind: 'image' | 'video',
  catalog: ModelTemplate[],
  options: ScriptOutputOptions = {},
) {
  const { shots } = scriptOutputEligibility(source, current, kind, undefined, options)
  return catalog.filter(
    (model) =>
      model.kind === kind &&
      model.canGenerate &&
      (model.minVideos ?? 0) === 0 &&
      shots.every(
        (shot) =>
          shot.referenceCount >= (model.minImages ?? 0) &&
          shot.referenceCount <= (model.maxImages ?? 0),
      ),
  )
}
