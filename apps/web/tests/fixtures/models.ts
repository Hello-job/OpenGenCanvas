// Test-only pre-publication capabilities. Production catalogs come from Go.
import type { ParameterField, ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
const choices = (
  key: string,
  label: string,
  values: string[],
  initial: string,
): ParameterField => ({
  key,
  label,
  default: initial,
  kind: 'choices',
  options: values.map((value) => ({ value, label: value })),
})
const ratio = (values: string[]): ParameterField =>
  ({ ...choices('ratio', '比例', values, '16:9'), visual: 'ratio' }) as ParameterField
const duration = (min: number, max: number): ParameterField => ({
  key: 'duration',
  label: '时长',
  default: 5,
  kind: 'range',
  min,
  max,
  step: 1,
  unit: '秒',
})
const audio: ParameterField = {
  key: 'audio',
  label: '声音',
  default: true,
  kind: 'choices',
  options: [
    { value: true, label: '开启' },
    { value: false, label: '关闭' },
  ],
}
export const builtinModels: ModelTemplate[] = [
  {
    id: 'seedream-4.5',
    revision: 'apimart-2026-10-22',
    name: 'Seedream 4.5',
    kind: 'image',
    canGenerate: true,
    minImages: 0,
    maxImages: 4,
    minVideos: 0,
    maxVideos: 0,
    source: 'https://docs.apimart.ai/en/api-reference/images/seedream-4.5/generation',
    fields: [
      choices('resolution', '清晰度', ['2K', '4K'], '2K'),
      ratio(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2', '21:9', '9:21']),
    ],
  },
  {
    id: 'nano-banana-pro',
    revision: 'apimart-2026-10-22',
    name: 'Nano Banana Pro',
    kind: 'image',
    canGenerate: true,
    minImages: 0,
    maxImages: 4,
    minVideos: 0,
    maxVideos: 0,
    source: 'https://docs.apimart.ai/en/api-reference/images/gemini-3-pro/generation',
    fields: [
      choices('resolution', '清晰度', ['1K', '2K', '4K'], '1K'),
      ratio(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9']),
    ],
  },
  {
    id: 'seedance-1.5-pro',
    revision: 'apimart-2026-10-22',
    name: 'Seedance 1.5 Pro',
    kind: 'video',
    canGenerate: false,
    source: 'https://docs.apimart.ai/en/api-reference/videos/seedance-1-5-pro/generation',
    fields: [
      choices('resolution', '清晰度', ['480P', '720P', '1080P'], '720P'),
      ratio(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']),
      duration(4, 12),
      audio,
    ],
  },
  {
    id: 'kling-3.0',
    revision: 'apimart-2026-10-22',
    name: 'Kling 3.0',
    kind: 'video',
    canGenerate: false,
    source: 'https://docs.apimart.ai/en/api-reference/videos/kling-v3/generation',
    fields: [
      {
        key: 'quality',
        label: '画质',
        default: 'standard',
        kind: 'choices',
        options: [
          { value: 'standard', label: '标准' },
          { value: 'pro', label: '高画质' },
          { value: '4k', label: '4K' },
        ],
      },
      ratio(['16:9', '9:16', '1:1']),
      duration(3, 15),
      { ...audio, default: false },
    ],
  },
]
