import type { components } from '@opengencanvas/contracts'
import type { GatewayItem } from '@/pages/admin/metering/types'
import { meterMessages as t } from '@/i18n/messages/metering'

export type Program = components['schemas']['MeterProgram']
export type Meter = components['schemas']['UsageField']
export type Capabilities = { request: string[]; tokens: boolean; meters: Meter[] }
export function parameterVariables(options: { key: string; values: unknown[] }[]) {
  return options
    .filter(
      (f) =>
        /^[a-z][a-z0-9_]*$/.test(f.key) &&
        f.values.length > 0 &&
        f.values.every((v) => typeof v === 'number' || typeof v === 'boolean'),
    )
    .map((f) => 'param_' + f.key)
}
export function modelCapabilities(
  item: Pick<GatewayItem, 'model' | 'tokenMetering' | 'meters'>,
): Capabilities {
  const m = item.model
  return {
    request: [
      'request',
      ...(m.fields.some((f) => f.key === 'duration') ? ['duration'] : []),
      ...(m.kind !== 'chat' && m.maxImages ? ['images'] : []),
      ...(m.kind !== 'chat' && m.maxVideos ? ['reference_seconds'] : []),
      ...(m.audioMode === 'tts' ? ['characters'] : []),
      ...parameterVariables(
        m.fields.flatMap((f) =>
          f.kind === 'choices' ? [{ key: f.key, values: f.options.map((o) => o.value) }] : [],
        ),
      ),
      ...m.fields.filter((f) => f.kind !== 'choices').map((f) => 'param_' + f.key),
    ],
    tokens: item.tokenMetering,
    meters: item.meters ?? [],
  }
}

export function freshProgram(): Program {
  return { plugin: 'request', formula: '' }
}
export function cleanProgram(p: Program) {
  if (!p.formula.trim()) throw new Error(t.required)
  return {
    plugin: p.plugin,
    formula: p.formula.trim(),
    estimate: p.estimate?.trim() || undefined,
    hold: p.hold?.trim() || undefined,
  }
}
export function configMeters(value: unknown): Meter[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (f): f is Meter =>
      !!f && typeof f.key === 'string' && typeof f.path === 'string' && typeof f.unit === 'string',
  )
}

export function validateMeters(value: unknown) {
  if (value === undefined) return
  const fields = configMeters(value)
  if (
    !Array.isArray(value) ||
    fields.length !== value.length ||
    fields.length > 12 ||
    new Set(fields.map((f) => f.key)).size !== fields.length ||
    fields.some(
      (f) =>
        !/^usage_[a-z][a-z0-9_]{0,31}$/.test(f.key) ||
        !/^[a-z][a-z0-9_]{0,23}$/.test(f.unit) ||
        !/^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9_-]{1,64}){0,9}$/.test(f.path),
    )
  )
    throw new Error(t.invalid)
}
