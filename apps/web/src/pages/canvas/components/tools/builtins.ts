import { createToolRegistry } from '@/pages/canvas/editor/tool-registry'
import { canvasViewRegistry } from '@/pages/canvas/components/groups/registry'
import { selectionGroupTools } from '@/pages/canvas/components/groups/selection-tools'
import { commonTools } from './common'

export const toolRegistry = createToolRegistry([
  ...canvasViewRegistry.list.flatMap((node) => node.tools ?? []),
  ...selectionGroupTools,
  ...commonTools,
])
