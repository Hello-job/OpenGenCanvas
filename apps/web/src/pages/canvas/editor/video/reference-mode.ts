import type { ModelTemplate, ParameterField } from '@opengencanvas/client/lib/models/parameters'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { CanvasDocument, CanvasNode } from '../document'

export type VideoMode = NonNullable<NonNullable<CanvasNode['data']['authoring']>['videoMode']>
const labels = canvasMessages.videoPrompt

export function videoInputs(doc: CanvasDocument, target: string) {
  const sources = new Map(doc.nodes.map((node) => [node.id, node]))
  return doc.edges
    .filter((edge) => edge.target === target && !edge.derived)
    .sort((a, b) => a.order - b.order)
    .flatMap((edge) => sources.get(edge.source) ?? [])
}

// Auto stays on the provider's default path. Name it from the media actually
// connected, without changing a saved mode or turning a clip into an edit.
export function automaticVideoLabel(inputs: CanvasNode[], model?: ModelTemplate) {
  if (!model) return labels.modes.auto
  const media = new Set(
    inputs
      .filter(
        (n) =>
          n.data.result &&
          !n.data.imageStyle &&
          (n.type === 'video' || n.type === 'audio' || n.type === 'image'),
      )
      .map((n) => n.type),
  )
  if (media.size && model.supportsSeedanceDraft) return labels.modes.reference
  if (media.has('video')) return labels.videoMode
  if (media.has('image')) return labels.imageMode
  if (media.has('audio')) return labels.soundMode
  return labels.textMode
}

// Reference modes use the same distinct media IDs and input order as the generation request.
export function videoModeIssues(inputs: CanvasNode[], model?: ModelTemplate) {
  const images = new Set<string>()
  const videos = new Map<string, number>()
  const audio = new Set<string>()
  const issues: Partial<Record<VideoMode, string>> = {}
  if (!model?.supportsSeedanceDraft) {
    for (const key of ['frames', 'reference', 'edit', 'draft', 'final'] as const)
      issues[key] = labels.unsupported
    return issues
  }
  let pending = false
  for (const node of inputs) {
    const asset = node.data.result
    if (node.type === 'text') continue
    if (!asset || node.data.layerComposition) {
      pending = true
      continue
    }
    if (node.type === 'image') images.add(asset.id)
    if (node.type === 'video' && asset.contentType === 'video/mp4')
      videos.set(asset.id, asset.durationMs ?? 0)
    if (node.type === 'audio') audio.add(asset.id)
  }
  const duration = videos.values().next().value ?? 0
  if (images.size !== 2 || videos.size || audio.size) issues.frames = labels.frameIssue
  if (!images.size && !videos.size && !audio.size) issues.reference = labels.referenceIssue
  if (videos.size !== 1 || duration < 4000 || duration > 30000) issues.edit = labels.editIssue
  if (inputs.length !== 1 || videos.size !== 1) issues.final = labels.draftIssue
  if (pending) {
    issues.frames = issues.reference = issues.edit = issues.final = labels.notReady
  }
  return issues
}

// Promote the matching mode in the menu. Switching a reference to an edit
// also changes its billable duration, so it still takes a user selection.
export function suggestedVideoMode(
  inputs: CanvasNode[],
  issues: ReturnType<typeof videoModeIssues>,
): VideoMode {
  if (!issues.edit && !inputs.some((n) => n.type === 'image' || n.type === 'audio')) return 'edit'
  if (!issues.reference) return 'reference'
  return 'auto'
}

// Keep inputs fixed by the selected mode out of the editable controls. The
// summary still exposes their effective values, including the source duration.
export function videoParameterFields(fields: ParameterField[], mode: VideoMode | undefined) {
  return fields
    .filter(({ key }) => {
      if ((mode === 'frames' || mode === 'edit') && key === 'ratio') return false
      if (mode === 'edit' && key === 'duration') return false
      if (mode === 'draft' && key === 'resolution') return false
      if (mode === 'final' && ['duration', 'ratio', 'audio'].includes(key)) return false
      return true
    })
    .map((field) => {
      if (mode === 'final' && field.key === 'resolution' && field.kind === 'choices') {
        return {
          ...field,
          options: field.options.filter(({ value }) => value === '1080p' || value === '4k'),
        }
      }
      return field
    })
}
