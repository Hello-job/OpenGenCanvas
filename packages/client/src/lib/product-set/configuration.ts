import {
  validValue,
  type GenerationSettings,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import type { EcommercePublicConfig } from '@opengencanvas/client/types/ecommerce'
import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'

export function ecommerceModelEligible(model: ModelTemplate, tool: ProductTool) {
  const references = tool === 'hot-seller-replicate' ? 2 : 1
  return (
    model.kind === 'image' &&
    model.canGenerate &&
    (model.maxImages ?? 0) >= references &&
    (model.minImages ?? 0) <= references &&
    (model.minVideos ?? 0) === 0 &&
    model.maxVideos === 0
  )
}

export function ecommerceSettings(
  config: EcommercePublicConfig,
  previous?: GenerationSettings,
): GenerationSettings {
  if (!config.available || !config.model) throw new Error('该功能当前不可用')
  const parameters = { ...config.parameters }
  for (const field of config.model.fields) {
    const value = previous?.parameters[field.key]
    if (
      field.kind === 'choices' &&
      (field.visual === 'ratio' ||
        (field.key === 'resolution' && config.allowResolutionSelection)) &&
      value !== undefined &&
      validValue(field, value)
    )
      parameters[field.key] = value
  }
  return {
    modelId: config.model.id,
    templateRevision: config.model.revision,
    parameters,
    drafts: {},
  }
}

export function ecommerceConfigurationIssue(
  config?: EcommercePublicConfig,
  settings?: GenerationSettings,
  version?: number,
) {
  if (!config || !config.available || !config.model) {
    if (config?.reason === 'disabled') return '该功能已停用'
    if (config?.reason === 'model_changed')
      return '后台模型配置已更新，请联系管理员重新保存功能配置'
    if (config?.reason === 'model_unavailable') return '后台配置的模型不可用，请联系管理员'
    return '该功能尚未配置模型，请联系管理员'
  }
  if (
    settings &&
    (version !== config.version ||
      settings.modelId !== config.model.id ||
      settings.templateRevision !== config.model.revision ||
      config.model.fields.some(
        (field) =>
          (field.kind !== 'choices' ||
            (field.visual !== 'ratio' &&
              !(field.key === 'resolution' && config.allowResolutionSelection))) &&
          settings.parameters[field.key] !== config.parameters[field.key],
      ))
  )
    return '功能配置已更新，请重新载入配置'
  return ''
}
