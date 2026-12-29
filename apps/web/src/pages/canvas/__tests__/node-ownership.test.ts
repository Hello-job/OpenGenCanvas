import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { builtinModels } from '@tests/fixtures/models'
import { parseClipboardNode } from '@/pages/canvas/editor/clipboard'
import { serializeCanvas } from '@/pages/canvas/editor/persistence'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { toolRegistry } from '@/pages/canvas/components/tools/builtins'
import {
  createToolRegistry,
  type ToolContext,
  type ToolDefinition,
} from '@/pages/canvas/editor/tool-registry'
import { createNodePolicyRegistry } from '@/pages/canvas/editor/nodes/policy'
import { imagePolicy } from '@/pages/canvas/editor/nodes/image'
import { videoPolicy } from '@/pages/canvas/editor/nodes/video'
import type { ImageAsset, ImageTaskInput } from '@opengencanvas/client/types/image-generation'

const asset: ImageAsset = {
  id: '11111111-1111-4111-8111-111111111111',
  url: '/api/v1/image-assets/owned',
  contentType: 'image/png',
  width: 360,
  height: 640,
  byteSize: 100,
  createdAt: '2026-10-23T00:00:00Z',
}
function fixture() {
  const editor = createCanvasEditor(builtinModels)
  editor.commands.add('image', { x: 0, y: 0 })
  const image = editor.read().selectedId!
  editor.commands.setModel(image, builtinModels[0].id)
  editor.commands.add('video', { x: 600, y: 0 })
  const video = editor.read().selectedId!
  editor.commands.setModel(video, builtinModels[2].id)
  return { editor, image, video }
}
function context(editor: ReturnType<typeof createCanvasEditor>, nodeId: string): ToolContext {
  return {
    editor,
    nodeId,
    point: { x: 0, y: 0 },
    copy: vi.fn<ToolContext['copy']>(),
    paste: vi.fn<ToolContext['paste']>(),
    download: vi.fn<ToolContext['download']>(),
  }
}

describe('node configuration and persistence ownership', () => {
  it('keeps image/video models separate and preserves each type’s parameter drafts', () => {
    const { editor, image, video } = fixture()
    const before = editor.read().nodes
    editor.commands.setModel(image, builtinModels[2].id)
    editor.commands.setModel(video, builtinModels[0].id)
    expect(editor.read().nodes).toBe(before)
    editor.commands.setParameter(video, 'duration', 8)
    editor.commands.setParameter(image, 'duration', 8)
    expect(editor.read().nodes[0]).toBe(before[0])
    expect(editor.read().nodes[1].data.generation?.parameters.duration).toBe(8)
    editor.commands.setModel(video, builtinModels[3].id)
    editor.commands.setParameter(video, 'duration', 10)
    editor.commands.setModel(video, builtinModels[2].id)
    expect(editor.read().nodes[1].data.generation?.parameters.duration).toBe(8)
    editor.commands.setWritable(false)
    const readonly = editor.read().nodes
    editor.commands.setParameter(video, 'duration', 9)
    expect(editor.read().nodes).toBe(readonly)
  })
  it('rejects a mismatched model restored into a node, even if its adapter can generate', () => {
    const { editor, image } = fixture()
    editor.document.setState((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === image
          ? {
              ...n,
              data: { ...n.data, generation: s.nodes[1].data.generation },
            }
          : n,
      ),
    }))
    const before = editor.read().nodes
    editor.commands.setParameter(image, 'duration', 9)
    expect(editor.read().nodes).toBe(before)
    expect(() =>
      imageInput(
        editor.read(),
        builtinModels.map((m) => ({ ...m, canGenerate: true })),
        image,
      ),
    ).toThrow('图片模型')
  })
  it('keeps image assets/tasks out of video saves, reloads and clipboard data', () => {
    const { editor, image, video } = fixture()
    editor.document.setState((s) => ({
      nodes: s.nodes.map((n) => ({ ...n, data: { ...n.data, result: asset } })),
    }))
    const saved = serializeCanvas(editor.read(), {
      [image]: 'image-task',
      [video]: 'invalid-video-task',
    })
    expect(saved.nodes[0]).toMatchObject({
      taskId: 'image-task',
      data: { assetId: asset.id },
      result: asset,
    })
    expect(saved.nodes[1].data).not.toHaveProperty('assetId')
    expect(saved.nodes[1]).not.toHaveProperty('result')
    expect(saved.nodes[1]).not.toHaveProperty('taskId')
    expect(saved.nodes[1].size).toEqual({ width: 480, height: 270 })
    const contaminated = structuredClone(saved)
    contaminated.nodes[1] = {
      ...contaminated.nodes[1],
      result: asset,
      taskId: 'invalid-video-task',
    }
    const recovered = createCanvasEditor(builtinModels)
    recovered.commands.load(contaminated, contaminated.nodes)
    expect(recovered.images.read().nodeTasks).toEqual({ [image]: 'image-task' })
    expect(recovered.read().nodes[1].data.result).toBeUndefined()
    expect(recovered.read().nodes[1].data.generation).toEqual(
      editor.read().nodes[1].data.generation,
    )
    const copied = parseClipboardNode(
      JSON.stringify({ format: 'opengencanvas-node-v1', node: editor.read().nodes[1] }),
      builtinModels,
    )
    expect(copied?.data.result).toBeUndefined()
    expect(copied?.data.generation?.modelId).toBe(builtinModels[2].id)
  })
  it('rejects duplicate policies and keeps view/save sizing driven by the type policy', () => {
    expect(() => createNodePolicyRegistry([imagePolicy, imagePolicy])).toThrow(
      'Duplicate node policy',
    )
    const registry = createNodePolicyRegistry([imagePolicy, videoPolicy])
    expect(registry.has('unknown')).toBe(false)
    expect(() => registry.get('text')).toThrow('Unregistered node policy')
  })
})

describe('image execution and tool ownership', () => {
  it('keeps independent media retry state and excludes other editors', () => {
    const { editor, image, video } = fixture()
    const input: ImageTaskInput = {
      nodeId: image,
      requestId: 'fixed-request',
      modelId: builtinModels[0].id,
      templateRevision: builtinModels[0].revision,
      prompt: 'original',
      parameters: {},
      inputAssetIds: [],
    }
    const listener = vi.fn<() => void>()
    editor.document.subscribe(listener)
    editor.images.setSubmission(image, {
      input,
      pending: false,
      retryable: true,
      error: 'unknown response',
    })
    editor.images.setSubmission(video, { input: { ...input, nodeId: video }, pending: true })
    expect(editor.images.read().submissions[image]?.input).toBe(input)
    expect(editor.images.read().submissions[video]?.input.nodeId).toBe(video)
    expect(editor.read()).not.toHaveProperty('submissions')
    expect(editor.read()).not.toHaveProperty('tasks')
    expect(editor.commands).not.toHaveProperty('acceptTask')
    expect(createCanvasEditor().images.read().submissions).toEqual({})
    expect(listener).not.toHaveBeenCalled()
    editor.commands.edit(image, 'new draft')
    expect(editor.images.read().submissions[image]?.input).toBe(input)
  })
  it('only offers and executes image download on image nodes, including readonly views', async () => {
    const { editor, image, video } = fixture()
    editor.document.setState((s) => ({
      nodes: s.nodes.map((n) => ({ ...n, data: { ...n.data, result: asset } })),
    }))
    const imageContext = context(editor, image),
      videoContext = context(editor, video)
    expect(toolRegistry.forPlacement('node', imageContext).map((t) => t.id)).toContain(
      'image.download',
    )
    expect(toolRegistry.forPlacement('node', videoContext).map((t) => t.id)).not.toContain(
      'image.download',
    )
    expect(toolRegistry.forPlacement('node', videoContext).map((t) => t.id)).toContain('duplicate')
    await toolRegistry.execute('image.download', videoContext)
    expect(videoContext.download).not.toHaveBeenCalled()
    editor.commands.setWritable(false)
    await toolRegistry.execute('image.download', imageContext)
    expect(imageContext.download).toHaveBeenCalledWith(`${asset.url}?download=1`)
    const count = editor.read().nodes.length
    await toolRegistry.execute('duplicate', imageContext)
    expect(editor.read().nodes).toHaveLength(count)
  })
  it('accepts a separate video tool without adding a canvas-editor dispatch branch', async () => {
    const { editor, image, video } = fixture()
    const definition: ToolDefinition = {
      id: 'video.test-prompt',
      label: 'Test',
      nodeTypes: ['video'],
      placements: ['node'],
      mutates: true,
      run: ({ editor, nodeId }) => editor.commands.edit(nodeId!, 'video tool draft'),
    }
    const registry = createToolRegistry([definition])
    await registry.execute(definition.id, context(editor, image))
    expect(editor.read().nodes[0].data.prompt).toBe('')
    await registry.execute(definition.id, context(editor, video))
    expect(editor.read().nodes[1].data.prompt).toBe('video tool draft')
    editor.commands.undo()
    expect(editor.read().nodes[1].data.prompt).toBe('')
    editor.commands.setWritable(false)
    await registry.execute(definition.id, context(editor, video))
    expect(editor.read().nodes[1].data.prompt).toBe('')
  })
})
