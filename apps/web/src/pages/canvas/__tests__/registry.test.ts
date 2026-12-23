import { Type } from 'lucide-react'
import { createNodeRegistry, type NodeDefinition } from '@/pages/canvas/components/nodes/registry'
import { describe, expect, it, vi } from 'vitest'
import { createToolRegistry, type ToolContext } from '@/pages/canvas/editor/tool-registry'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'

describe('tool registration boundary', () => {
  it('rejects duplicate IDs and allows a separately registered node tool', async () => {
    const run = vi.fn<(context: ToolContext) => void>()
    const definition = {
      id: 'test-crop',
      label: 'Test crop',
      placements: ['node'] as const,
      nodeTypes: ['image'] as const,
      mutates: true,
      run,
    }
    expect(() => createToolRegistry([definition, definition])).toThrow('Duplicate tool')
    const registry = createToolRegistry([definition]),
      editor = createCanvasEditor()
    editor.commands.add('image', { x: 0, y: 0 })
    const context: ToolContext = {
      editor,
      nodeId: editor.read().selectedId!,
      point: { x: 0, y: 0 },
      copy: vi.fn<ToolContext['copy']>(),
      paste: vi.fn<ToolContext['paste']>(),
      download: vi.fn<ToolContext['download']>(),
    }
    await registry.execute('test-crop', context)
    expect(run).toHaveBeenCalledTimes(1)
    editor.commands.setWritable(false)
    await registry.execute('test-crop', context)
    expect(run).toHaveBeenCalledTimes(1)
    editor.commands.setWritable(true)
    editor.commands.removeNodes([context.nodeId!])
    await registry.execute('test-crop', context)
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe('node view registration', () => {
  it('keeps component identities stable and rejects ambiguous registrations', () => {
    const definition: NodeDefinition = {
      type: 'text',
      label: 'Text',
      Icon: Type,
      Component: () => null,
      acceptsInput: false,
      size: () => ({ width: 350, height: 180 }),
    }
    const registry = createNodeRegistry([definition])
    expect(registry.get('text').Component).toBe(definition.Component)
    expect(registry.list[0]).toBe(registry.get('text'))
    expect(() => registry.get('image')).toThrow('Unregistered node type')
    expect(() => createNodeRegistry([definition, definition])).toThrow('Duplicate node type')
  })
})
