import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { modelIconFamily } from '@opengencanvas/client/lib/models/icons'

export function isSeedreamModel(model: ModelTemplate) {
  return model.kind === 'image' && modelIconFamily(model) === 'seed'
}

export function sidebarImageModel(models: ModelTemplate[]) {
  const enabled = models.filter((model) => model.kind === 'image' && model.canGenerate)
  return enabled.find(isSeedreamModel) ?? enabled[0]
}
