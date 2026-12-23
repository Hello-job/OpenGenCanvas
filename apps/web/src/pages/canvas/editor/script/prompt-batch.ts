import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ScriptDocument } from '@/types/script'
import { scriptPromptState } from './document'

type PromptBatch = NonNullable<NonNullable<CanvasNode['data']['scriptView']>['promptBatch']>

export function scriptPromptBatchReview(doc: ScriptDocument, shotIds: string[]) {
  return shotIds.filter((id) => {
    const shot = doc.shots.find((item) => item.id === id)
    return (
      !shot ||
      !shot.composed ||
      scriptPromptState(shot, 'image') !== 'synced' ||
      scriptPromptState(shot, 'video') !== 'synced'
    )
  })
}

// "applied" confirms that the canonical result was saved, including a result
// with invalid or omitted rows. It does not certify that every target succeeded.
export function scriptPromptBatchProgress(plan: PromptBatch, doc: ScriptDocument) {
  const applied = plan.chunks.filter((chunk) => chunk.status === 'applied'),
    appliedIds = applied.flatMap((chunk) => chunk.shotIds),
    reviewShotIds = scriptPromptBatchReview(doc, appliedIds),
    review = new Set(reviewShotIds)
  return {
    appliedChunks: applied.length,
    readyShots: appliedIds.filter((id) => !review.has(id)).length,
    reviewShotIds,
    allApplied: applied.length === plan.chunks.length,
  }
}
