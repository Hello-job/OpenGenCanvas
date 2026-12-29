import type { AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { validValue, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

type ImageSelection = NonNullable<AgentMediaOptions['imageModels']>[number]

export function agentImageSelection(
  model: ModelTemplate,
  previous?: ImageSelection,
): ImageSelection {
  return {
    id: model.id,
    revision: model.revision,
    imageParameters: Object.fromEntries(
      model.fields
        .filter((field) => field.key === 'ratio' || field.key === 'resolution')
        .map((field) => [
          field.key,
          previous?.imageParameters?.[field.key as 'ratio' | 'resolution'] ?? field.default,
        ]),
    ),
  }
}

export function defaultAgentMedia(options: AgentMediaOptions, models: ModelTemplate[]) {
  const candidates = (kind: 'image' | 'video' | 'audio') =>
    models
      .filter((model) => model.kind === kind && model.canGenerate)
      .map((model) =>
        kind === 'image' ? agentImageSelection(model) : { id: model.id, revision: model.revision },
      )
  return {
    ...options,
    image: undefined,
    video: undefined,
    imageModels: (
      options.imageModels ?? (options.image ? [options.image] : candidates('image'))
    ).map((selection) => {
      const model = models.find(
        (item) => item.id === selection.id && item.revision === selection.revision,
      )
      return model ? agentImageSelection(model, selection) : selection
    }),
    videoModels: options.videoModels ?? (options.video ? [options.video] : candidates('video')),
    audioModels: options.audioModels ?? [],
  }
}

// The picker shows all eligible image/video candidates until that list is edited.
// Preserve the distinction between an untouched list, an explicit [] and a selection.
export function agentMediaPreferences(
  saved: AgentMediaOptions,
  displayed: AgentMediaOptions,
  next: AgentMediaOptions = displayed,
): AgentMediaOptions {
  return {
    ...next,
    imageModels:
      !saved.image && !saved.imageModels && next.imageModels === displayed.imageModels
        ? undefined
        : next.imageModels,
    videoModels:
      !saved.video && !saved.videoModels && next.videoModels === displayed.videoModels
        ? undefined
        : next.videoModels,
  }
}

export function selectedAgentModels(options: AgentMediaOptions, models: ModelTemplate[]) {
  const selections = [
    ...(options.imageModels ?? []),
    ...(options.videoModels ?? []),
    ...(options.audioModels ?? []),
  ]
  return models.filter((model) =>
    selections.some(
      (selection) =>
        selection.id === model.id && selection.revision === model.revision && model.canGenerate,
    ),
  )
}

export function agentMediaSelectionChanged(options: AgentMediaOptions, models: ModelTemplate[]) {
  return [
    ...(options.imageModels ?? []),
    ...(options.videoModels ?? []),
    ...(options.audioModels ?? []),
  ].some(
    (selection) =>
      !models.some(
        (model) =>
          model.id === selection.id &&
          model.revision === selection.revision &&
          model.canGenerate &&
          Object.entries(selection.imageParameters ?? {}).every(([key, value]) => {
            const field = model.fields.find((item) => item.key === key)
            return model.kind === 'image' && field && validValue(field, value)
          }),
      ),
  )
}
