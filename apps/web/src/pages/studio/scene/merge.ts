import { insertStudioShot } from '@/pages/studio/scene/choreography'
import type { StudioBuildResult, StudioDocument, StudioOverride } from '@/types/studio'

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => same(v, b[i]))
    )
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every((key) => Object.hasOwn(right, key) && same(left[key], right[key]))
  )
}

export const sameStudioBase = (a: StudioDocument, b: StudioDocument) =>
  (a.baseAssetId ?? '') === (b.baseAssetId ?? '') && a.source === b.source

function mergeItems<T extends { id: string }>(
  base: T[],
  current: T[],
  incoming: T[],
  fallback: T[] = [],
): T[] {
  const before = new Map(base.map((item) => [item.id, item])),
    local = new Map(current.map((item) => [item.id, item])),
    next = new Map(incoming.map((item) => [item.id, item])),
    observed = new Map(fallback.map((item) => [item.id, item]))
  const merged: T[] = []
  for (const id of new Set([
    ...current.map((item) => item.id),
    ...incoming.map((item) => item.id),
  ])) {
    const edited = local.get(id),
      proposed = next.get(id),
      original = before.get(id) ?? (edited && proposed ? observed.get(id) : undefined)
    if (!edited) {
      if (!original && proposed) merged.push(proposed)
    } else if (!original || !same(original, edited)) {
      if (original && proposed) {
        const item = { ...proposed }
        for (const key of Object.keys(edited) as (keyof T)[])
          if (!same(edited[key], original[key])) item[key] = edited[key]
        merged.push(item)
      } else merged.push(edited)
    } else if (proposed) merged.push(proposed)
  }
  return merged
}

/** Three-way merge: explicit edits since acceptance take precedence over AI edits. */
export function mergeStudioResult(
  current: StudioDocument,
  base: StudioDocument,
  result: { build?: StudioBuildResult; document?: StudioDocument; baseObjects?: StudioOverride[] },
  replace = false,
): StudioDocument {
  if (!replace && !sameStudioBase(current, base))
    throw new Error('底层场景已被替换，生成结果已保留，请先预览')
  if (result.build) {
    const merged = result.document
      ? mergeStudioResult(
          current,
          base,
          { document: result.document, baseObjects: result.baseObjects },
          replace,
        )
      : current
    return {
      ...merged,
      baseAssetId: result.build.asset.id,
      source: result.build.source,
      duration: Math.max(merged.duration, result.build.duration, 0.2),
    }
  }
  if (!result.document) return current
  const incoming = result.document
  const merged = { ...incoming, appliedRunIds: current.appliedRunIds }
  for (const key of [
    'aspectRatio',
    'duration',
    'background',
    'environmentIntensity',
    'outputIds',
  ] as const)
    Object.assign(merged, { [key]: same(current[key], base[key]) ? incoming[key] : current[key] })
  merged.entities = mergeItems(base.entities, current.entities, incoming.entities)
  merged.overrides = mergeItems(
    base.overrides,
    current.overrides,
    incoming.overrides,
    result.baseObjects,
  )
  merged.actorTracks = mergeItems(
    base.actorTracks ?? [],
    current.actorTracks ?? [],
    incoming.actorTracks ?? [],
  )
  merged.paths = mergeItems(base.paths, current.paths, incoming.paths)
  const cuts = mergeItems(base.shots, current.shots, incoming.shots)
  const localCuts = current.shots.filter(
    (shot) =>
      !same(
        shot,
        base.shots.find((old) => old.id === shot.id),
      ),
  )
  const protectedIds = new Set(localCuts.map((shot) => shot.id))
  merged.shots = [...cuts.filter((shot) => !protectedIds.has(shot.id)), ...localCuts].reduce(
    (shots, shot) => insertStudioShot(shots, shot),
    [] as StudioDocument['shots'],
  )
  return merged
}

/** The marker travels through the same save batch as the merged scene. */
export function applyStudioResult(
  current: StudioDocument,
  base: StudioDocument,
  result: { build?: StudioBuildResult; document?: StudioDocument; baseObjects?: StudioOverride[] },
  runId: string,
  replace = false,
): StudioDocument {
  if (current.appliedRunIds?.includes(runId)) return current
  const merged = mergeStudioResult(current, base, result, replace)
  return { ...merged, appliedRunIds: [...(current.appliedRunIds ?? []).slice(-255), runId] }
}
