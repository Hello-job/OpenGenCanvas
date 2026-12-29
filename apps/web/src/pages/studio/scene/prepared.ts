import type { AgentRunDetail } from '@opengencanvas/client/types/agent'
import type {
  StudioBuildResult,
  StudioDocument,
  StudioEditorContext,
  StudioOverride,
} from '@/types/studio'
import { mergeStudioResult } from '@/pages/studio/scene/merge'

type Prepared = {
  prepared: true
  baseRevision: number
  readStepId?: number
  build?: StudioBuildResult
  document?: StudioDocument
  baseDocument?: StudioDocument
  baseObjects?: StudioOverride[]
}

/** A run prepares one combined result, not just its last successful tool receipt. */
export function studioPrepared(turn: AgentRunDetail): Prepared | null {
  if (turn.run.status !== 'succeeded') return null
  let combined: Prepared | null = null
  for (const step of [...turn.steps].sort((a, b) => a.id - b.id)) {
    if (
      step.outcome !== 'success' ||
      !['studio_build_scene', 'studio_edit_scene'].includes(step.name)
    )
      continue
    const value = step.result?.details as Partial<Prepared> | undefined
    if (
      !value?.prepared ||
      (!value.build?.asset.id && !value.document) ||
      typeof value.baseRevision !== 'number'
    )
      continue
    const read = turn.steps
      .filter(
        (s) =>
          s.name === 'studio_read_scene' &&
          s.outcome === 'success' &&
          (value.readStepId ? s.id === value.readStepId : s.id < step.id),
      )
      .sort((a, b) => a.id - b.id)
      .at(-1)
    const observed = read?.result?.details as
      | { document?: StudioDocument; editor?: StudioEditorContext }
      | undefined
    if (!combined)
      combined = {
        prepared: true,
        baseRevision: value.baseRevision,
        readStepId: value.readStepId,
        baseDocument: observed?.document,
        baseObjects: observed?.editor?.objects.map(({ kind: _kind, ...object }) => object),
      }
    if (value.build) combined.build = value.build
    if (value.document) {
      // Only this tool's delta overrides previous receipts. Unchanged baseline arrays
      // must not erase a camera plan prepared by the build earlier in this same run.
      combined.document =
        combined.document && observed?.document
          ? mergeStudioResult(
              value.document,
              observed.document,
              { document: combined.document },
              true,
            )
          : value.document
    }
  }
  return combined
}

/** Legacy last-tool-only saves can carry a run marker while still missing its GLB. */
export function studioMissingBuild(
  document: StudioDocument,
  result: Prepared | null,
  runId: string,
) {
  return (
    !!result?.build &&
    !!document.appliedRunIds?.includes(runId) &&
    !document.baseAssetId &&
    !document.source &&
    !result.baseDocument?.baseAssetId &&
    !result.baseDocument?.source
  )
}
