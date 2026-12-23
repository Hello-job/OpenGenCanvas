import { validatePoll } from './manifest-poll'
import { validateMeters } from '@/pages/admin/metering/utils/program'
import type { ModelInput } from '../types'

export type CustomMedia = NonNullable<ModelInput['customMedia']>
type Parameter = CustomMedia['parameters'][number]

function parameterDraft(p: Parameter, id: string) {
  return {
    id,
    key: p.key,
    label: p.label,
    target: p.target,
    values: p.values
      .map((v) =>
        typeof v === 'string' && (/^(true|false)$/.test(v) || Number.isFinite(Number(v)))
          ? JSON.stringify(v)
          : String(v),
      )
      .join(', '),
    default: JSON.stringify(p.default),
  }
}

export function customMediaDraft(config?: CustomMedia) {
  return {
    manifest: JSON.stringify(
      config?.manifest ?? {
        version: 1,
        submitPath: '/generate',
        modelField: 'model',
        promptField: 'prompt',
        resultPath: 'data.url',
      },
      null,
      2,
    ),
    protocol: config?.protocol,
    audioMode: config?.audioMode,
    upstreamModel: config?.upstreamModel ?? '',
    source: config?.source ?? '',
    reportsTokenUsage: config?.reportsTokenUsage ?? false,
    promptLimit: config?.promptLimit.toString() ?? '',
    imageField: config?.imageField ?? '',
    minImages: config?.minImages ?? 0,
    maxImages: config?.maxImages ?? 0,
    parameters: config?.parameters.map((p, index) => parameterDraft(p, String(index))) ?? [],
    rules: JSON.stringify(config?.rules ?? [], null, 2),
  }
}

export type CustomDraft = ReturnType<typeof customMediaDraft>

export function newParameter(key: string) {
  const types: Record<string, [string, string]> = {
    resolution: ['分辨率', 'resolution'],
    duration: ['时长（秒）', 'duration'],
    ratio: ['宽高比', 'aspect_ratio'],
    quality: ['质量', 'quality'],
  }
  const [label, target] = types[key] ?? ['', '']
  return { id: crypto.randomUUID(), key, target, label, values: '', default: '' }
}

export function parameterValues(raw: string): Parameter['values'] {
  const entries = raw
    .split(/[,，]/)
    .map((v) => v.trim())
    .filter(Boolean)
  return entries.map((value) => {
    try {
      const parsed: unknown = JSON.parse(value)
      if (typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean')
        return parsed
    } catch {
      // Unquoted labels such as 720p are common supplier enum values.
    }
    return value
  })
}

export function buildCustomMedia(draft: CustomDraft): CustomMedia {
  if (draft.protocol === 'chat-image')
    return {
      protocol: draft.protocol,
      reportsTokenUsage: false,
      upstreamModel: draft.upstreamModel,
      source: draft.source,
      promptLimit: Number(draft.promptLimit),
      parameters: [],
    }
  const parameters = draft.parameters.map((p) => {
    const values = parameterValues(p.values)
    if (!values.length) throw new Error(`请为「${p.label || p.key}」填写可选值`)
    const selected = values.find((v) => JSON.stringify(v) === p.default)
    if (selected === undefined) throw new Error(`请为「${p.label || p.key}」选择默认值`)
    return { key: p.key, target: p.target, label: p.label, values, default: selected }
  })
  let rules: CustomMedia['rules']
  try {
    rules = JSON.parse(draft.rules) as CustomMedia['rules']
    if (!Array.isArray(rules)) throw new Error()
  } catch {
    throw new Error('联动规则必须是有效的 JSON 数组')
  }
  let manifest: CustomMedia['manifest']
  if (draft.protocol === 'manifest') {
    try {
      manifest = JSON.parse(draft.manifest)
    } catch {
      throw new Error('协议必须是有效的 JSON')
    }
    validateMeters(manifest?.meters)
    if (manifest?.poll) validatePoll(manifest.poll)
  }
  return {
    ...(draft.protocol === 'manifest'
      ? { protocol: draft.protocol, manifest, audioMode: draft.audioMode }
      : {}),
    upstreamModel: draft.upstreamModel,
    source: draft.source,
    reportsTokenUsage: draft.reportsTokenUsage,
    promptLimit: Number(draft.promptLimit),
    ...(draft.imageField
      ? {
          imageField: draft.imageField as CustomMedia['imageField'],
          minImages: draft.minImages,
          maxImages: draft.maxImages,
        }
      : {}),
    parameters,
    rules,
  }
}
