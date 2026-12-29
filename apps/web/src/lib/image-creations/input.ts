import type { ImageToolInput } from '@opengencanvas/client/types/image-tool'

export function imageCreationInputKey(value: ImageToolInput) {
  return JSON.stringify({
    prompt: value.prompt,
    modelId: value.modelId,
    templateRevision: value.templateRevision,
    parameters: Object.fromEntries(
      Object.entries(value.parameters).sort(([a], [b]) => a.localeCompare(b)),
    ),
    inputAssetIds: value.inputAssetIds,
    style: value.style,
    productSet: value.productSet,
    productToolVersion: value.productToolVersion,
    count: value.productSet ? undefined : value.count,
    templateId: value.creation?.templateId,
    values: value.creation?.values,
    targets: value.creation?.targets,
    remakeReference: value.creation?.remakeReference,
  })
}
