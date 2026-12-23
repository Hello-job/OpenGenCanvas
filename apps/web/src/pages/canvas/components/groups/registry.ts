import { nodeRegistry } from '@/pages/canvas/components/nodes/builtins'
import { createNodeRegistry } from '@/pages/canvas/components/nodes/registry'
import { groupDefinition } from './basic/definition'
import { storyboardDefinition } from './grid/definition'

// Group records are persisted layout containers, never entries in Add Node.
export const groupDefinitions = [groupDefinition, storyboardDefinition] as const
export const canvasViewRegistry = createNodeRegistry([...nodeRegistry.list, ...groupDefinitions])
