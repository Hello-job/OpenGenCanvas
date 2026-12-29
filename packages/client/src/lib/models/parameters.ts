import { formatCredits } from '../credits/amount'
import type { components } from '@opengencanvas/contracts'
// Public capability templates only. Provider credentials and upstream IDs belong to Go.
// Reviewed against APIMart docs on 2026-10-22; only supported published adapters can generate.
export type ParameterValue = string | number | boolean
export type Parameters = Record<string, ParameterValue>
export type ParameterOption = components['schemas']['ModelParameterOption']
export type ParameterField = components['schemas']['ModelParameterField']
export type ModelTemplate = components['schemas']['PublicModel'] & { source?: string }

type ChoiceModel = Pick<ModelTemplate, 'id' | 'name' | 'description' | 'icon'> & { kind?: string }

export type ModelOption<T extends ChoiceModel = ChoiceModel> = {
  item: T
  number?: string
  label: string
}

// Number duplicate names in catalog order before filtering by the search query.
// The original item (including its id and revision) always owns the selection.
export function modelChoices<T extends ChoiceModel>(models: readonly T[], selected?: ChoiceModel) {
  const counts = new Map<string, number>()
  for (const { name } of models) counts.set(name, (counts.get(name) ?? 0) + 1)
  const seen = new Map<string, number>()
  const options = models.map((item): ModelOption<T> => {
    const { name } = item
    if (counts.get(name) === 1) return { item, label: name }
    const index = (seen.get(name) ?? 0) + 1
    seen.set(name, index)
    const number = String(index).padStart(2, '0')
    return { item, number, label: name + ' · ' + number }
  })
  const selectedLabel =
    options.find(({ item }) => item.id === selected?.id)?.label ?? selected?.name ?? ''
  return { options, selectedLabel }
}

export function modelBudgetLabel(
  model?: Pick<
    ModelTemplate,
    'name' | 'selection' | 'channelLabel' | 'priceTiers' | 'availability' | 'tags'
  >,
) {
  if (!model) return ''
  const suffix = model.selection === 'logical' ? '自动' : model.channelLabel
  const measured = model.availability?.successRate24h
  return [
    model.name,
    suffix,
    model.tags?.join(' / '),
    model.priceTiers?.length ? publicPriceLabel(model.priceTiers) : '',
    measured !== undefined ? `24 小时成功率 ${(100 * measured).toFixed(1)}%` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function publicPriceLabel(tiers: NonNullable<ModelTemplate['priceTiers']>) {
  const units: Record<string, string> = { request: '次', second: '秒', kilochars: '千字' }
  const values = new Map<string, string[]>()
  const add = (k: string, v: string | undefined) => {
    if (v !== undefined) values.set(k, [...(values.get(k) ?? []), v])
  }
  for (const t of tiers) {
    add('积分/' + (units[t.unit] ?? t.unit), t.amount)
    add('输入', t.input)
    add('输出', t.output)
    if (t.cached !== t.input) add('缓存', t.cached)
    add('预占', t.reserve)
  }
  const labels: string[] = []
  const tokens: string[] = []
  for (const [unit, amounts] of values) {
    let lo = BigInt(amounts[0]!),
      hi = lo
    for (const text of amounts) {
      const n = BigInt(text)
      if (n < lo) lo = n
      if (n > hi) hi = n
    }
    const range = formatCredits(String(lo)) + (lo === hi ? '' : '–' + formatCredits(String(hi)))
    if (unit === '预占') labels.push('预占 ' + range + ' 积分')
    else if (unit.startsWith('积分/')) labels.push(range + ' ' + unit)
    else tokens.push(unit + ' ' + range)
  }
  if (tokens.length) labels.unshift(tokens.join(' / ') + ' 积分/百万 Token')
  if (tiers.some((t) => t.unit === 'expression')) labels.unshift('动态计价')
  if (!labels.length) return ''
  return (tiers[0]?.shadow ? '试算 ' : '') + labels.join(' · ') + extraPriceLabel(tiers)
}

function extraPriceLabel(tiers: NonNullable<ModelTemplate['priceTiers']>) {
  if (!tiers.some((t) => t.extras)) return ''
  const items = tiers.length === 1 ? tiers[0].items : undefined
  const units: Record<string, string> = {
    request: '次',
    second: '秒',
    kilochars: '千字',
    characters: '字',
    reference_images: '张参考图',
    reference_seconds: '秒参考视频',
  }
  if (
    !items?.length ||
    items.length > 3 ||
    items.some((i) => i.included || i.minOutputSeconds || !units[i.meter])
  )
    return ' + 附加项'
  return (
    ' + 附加项 ' + items.map((i) => formatCredits(i.amount) + ' 积分/' + units[i.meter]).join('、')
  )
}

export type GenerationSettings = {
  modelId: string
  templateRevision: string
  parameters: Parameters
  drafts: Record<string, Parameters>
}
export function getModel(id?: string, catalog: ModelTemplate[] = []) {
  return catalog.find((model) => model.id === id)
}
const pixelSizePattern = /^[1-9]\d{0,3}x[1-9]\d{0,3}$/

export function validValue(field: ParameterField, value: ParameterValue | undefined): boolean {
  if (
    field.key === 'size' &&
    field.kind === 'choices' &&
    field.options.length === 46 &&
    field.options[0]?.imageSize &&
    typeof value === 'string' &&
    pixelSizePattern.test(value)
  ) {
    const [w, h] = value.split('x').map(Number)
    return (
      w % 16 === 0 &&
      h % 16 === 0 &&
      Math.max(w, h) <= 3840 &&
      w * h >= 655360 &&
      w * h <= 8294400 &&
      Math.max(w, h) <= 3 * Math.min(w, h)
    )
  }
  return field.kind === 'choices'
    ? field.options.some((option) => option.value === value)
    : typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= field.min &&
        value <= field.max &&
        Math.abs((value - field.min) / field.step - Math.round((value - field.min) / field.step)) <
          1e-8
}
function accepts(
  bounds: components['schemas']['ParameterOverride'] | undefined,
  value: ParameterValue,
) {
  if (!bounds) return true
  if (bounds.allowed && !bounds.allowed.includes(value)) return false
  if (bounds.min !== undefined && (typeof value !== 'number' || value < bounds.min)) return false
  return bounds.max === undefined || (typeof value === 'number' && value <= bounds.max)
}

// Constrain later fields only. Users can always change the first field to reach
// a disjoint combination, and stale values remain in the draft for review.
export function selectableFields(
  model?: ModelTemplate,
  parameters: Parameters = {},
): ParameterField[] {
  if (!model?.variants?.length) return model?.fields ?? []
  let remaining = model.variants
  return model.fields.map((field) => {
    if (!remaining.length) return field
    const bounds = remaining.map((v) => v.fields?.[field.key])
    remaining = remaining.filter((v) => accepts(v.fields?.[field.key], parameters[field.key]))
    if (bounds.some((b) => !b)) return field
    if (field.kind === 'choices')
      return {
        ...field,
        options: field.options.filter((o) => bounds.some((b) => accepts(b, o.value))),
      }
    return {
      ...field,
      min: Math.min(...bounds.map((b) => b?.min ?? field.min)),
      max: Math.max(...bounds.map((b) => b?.max ?? field.max)),
    }
  })
}
export function supportsVariant(
  model: ModelTemplate,
  parameters: Parameters,
  images?: number,
  videos?: number,
) {
  return (
    !model.variants?.length ||
    model.variants.some(
      (v) =>
        (images === undefined || v.images === images) &&
        (videos === undefined || v.videos === videos) &&
        Object.entries(v.fields ?? {}).every(([key, bounds]) => accepts(bounds, parameters[key])),
    )
  )
}
export function modelIssues(model: ModelTemplate, settings: GenerationSettings): string[] {
  const errors = model.fields
    .filter((field) => !validValue(field, settings.parameters[field.key]))
    .map((field) => field.key)
  for (const rule of model.rules ?? []) {
    if (!Object.entries(rule.when).every(([key, value]) => settings.parameters[key] === value))
      continue
    for (const [key, allowed] of Object.entries(rule.allowed)) {
      if (!allowed.includes(settings.parameters[key])) errors.push(key)
    }
  }
  if (!supportsVariant(model, settings.parameters)) errors.push('combination')
  if (model.revision !== settings.templateRevision) errors.push('revision')
  return errors
}
export function selectModel(
  previous: GenerationSettings | undefined,
  model: ModelTemplate,
): GenerationSettings {
  const saved = previous?.drafts[model.id]
  const parameters = Object.fromEntries(
    model.fields.map((field) => [
      field.key,
      [saved?.[field.key], previous?.parameters[field.key]].find((value) =>
        validValue(field, value),
      ) ?? field.default,
    ]),
  )
  return {
    modelId: model.id,
    templateRevision: model.revision,
    parameters: compatibleParameters(model, parameters),
    drafts: {
      ...previous?.drafts,
      ...(previous ? { [previous.modelId]: { ...previous.parameters } } : {}),
    },
  }
}
function compatibleParameters(model: ModelTemplate, parameters: Parameters): Parameters {
  const seen = new Set<string>()
  while (!seen.has(JSON.stringify(parameters))) {
    seen.add(JSON.stringify(parameters))
    const active = (model.rules ?? []).filter((rule) =>
      Object.entries(rule.when).every(([key, value]) => parameters[key] === value),
    )
    const field = model.fields.find((field) =>
      active.some((rule) => {
        const allowed = rule.allowed[field.key]
        return allowed && !allowed.includes(parameters[field.key])
      }),
    )
    if (!field) {
      if (supportsVariant(model, parameters)) return parameters
      break
    }
    const constraints = active.flatMap((rule) =>
      rule.allowed[field.key] ? [rule.allowed[field.key]] : [],
    )
    const value = [field.default, ...constraints.flat()].find(
      (value) =>
        validValue(field, value) && constraints.every((allowed) => allowed.includes(value)),
    )
    if (value === undefined) break
    parameters[field.key] = value
  }
  // Published defaults are validated together by Go; conflicting inherited values can fall back safely.
  return Object.fromEntries(model.fields.map((field) => [field.key, field.default]))
}
export type ImageSizeOption = { value: string; ratio: string; resolution: string }

export function imageSizeOptions(field: ParameterField): ImageSizeOption[] | undefined {
  if (field.key !== 'size' || field.kind !== 'choices') return
  const options: ImageSizeOption[] = []
  for (const { value, imageSize, label } of field.options) {
    if (typeof value !== 'string') return
    if (value === 'auto') options.push({ value, ratio: label, resolution: label })
    else if (imageSize) options.push({ value, ...imageSize })
    else return
  }
  if (options.some(({ value }) => value !== 'auto')) return options
}

export function parameterLabel(field: ParameterField, value: ParameterValue | undefined) {
  if (field.kind === 'range') return `${value ?? '—'}${field.unit}`
  const option = field.options.find((option) => option.value === value)
  if (option?.imageSize) return `${option.imageSize.ratio} · ${option.imageSize.resolution}`
  return option?.label ?? String(value ?? '—')
}
export function parameterSummary(model: ModelTemplate, settings: GenerationSettings) {
  return ['ratio', 'size', 'quality', 'resolution', 'duration']
    .flatMap((key) => {
      const field = model.fields.find((f) => f.key === key)
      return field ? [parameterLabel(field, settings.parameters[key])] : []
    })
    .join(' · ')
}
function previewDimensions(model?: ModelTemplate, parameters?: Parameters) {
  const ratio = parameters?.ratio
  const field = model?.fields.find((f) => f.key === 'ratio')
  if (
    field &&
    typeof ratio === 'string' &&
    /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(ratio) &&
    validValue(field, ratio)
  )
    return ratio.split(':').map(Number)

  // Some image models encode both aspect ratio and resolution in a single pixel size.
  const size = parameters?.size
  if (model?.kind === 'image' && typeof size === 'string' && pixelSizePattern.test(size)) {
    const sizeField = model.fields.find((f) => f.key === 'size')
    if (sizeField && validValue(sizeField, size)) return size.split('x').map(Number)
  }
  return [16, 9]
}

export function previewSize(
  settings?: GenerationSettings,
  catalog: ModelTemplate[] = [],
  result?: { width: number; height: number },
  savedSize?: { width: number; height: number },
) {
  const model = getModel(settings?.modelId, catalog)
  if (!model && !result && savedSize) return savedSize
  const [w, h] = result
    ? [result.width, result.height]
    : previewDimensions(model, settings?.parameters)
  // Bound the longest side so portrait nodes don't push the editor off screen.
  return {
    width: Math.max(32, Math.round(480 * Math.min(1, w / h))),
    height: Math.max(32, Math.round(480 * Math.min(1, h / w))),
  }
}
