import {
  modelIssues,
  selectModel,
  validValue,
  type GenerationSettings,
  type ModelTemplate,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'

// Current executable image adapters consume reference images. Never hard-code provider model names.
export const repaintModels = (catalog: ModelTemplate[]) =>
  catalog.filter(
    (m) =>
      m.kind === 'image' &&
      m.canGenerate &&
      (m.minImages ?? 0) <= 1 &&
      (m.maxImages ?? 0) >= 1 &&
      (m.minVideos ?? 0) === 0,
  )
export function repaintSettings(
  model: ModelTemplate,
  previous: GenerationSettings | undefined,
  ratio: number,
): GenerationSettings {
  const next = selectModel(previous, model)
  for (const field of model.fields) {
    if (!validValue(field, next.parameters[field.key])) next.parameters[field.key] = field.default
    if (field.key === 'ratio' && field.kind === 'choices') {
      const ratios = field.options.filter(
        (o) => typeof o.value === 'string' && /^\d+:\d+$/.test(o.value),
      )
      const distance = (value: ParameterValue) => {
        const [w, h] = String(value).split(':').map(Number)
        return Math.abs(Math.log(w / h / ratio))
      }
      const closest = [...ratios].sort((a, b) => distance(a.value) - distance(b.value))[0]
      if (closest) next.parameters.ratio = closest.value
    }
  }
  return next
}
export function validateRepaintSettings(
  prompt: string,
  settings: GenerationSettings | undefined,
  catalog: ModelTemplate[],
  requiresPrompt = true,
) {
  if (requiresPrompt && !prompt.trim()) throw new Error('请输入重绘提示词')
  const model = repaintModels(catalog).find((m) => m.id === settings?.modelId)
  if (!model || !settings || modelIssues(model, settings).length)
    throw new Error('请选择可用的图片模型并检查参数')
  if ([...prompt].length > 10000) throw new Error('重绘提示词过长')
  return settings
}
