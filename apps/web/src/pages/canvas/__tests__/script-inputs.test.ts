import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { canConnect, type CanvasDocument, type CanvasNode } from '@/pages/canvas/editor/document'
import { serializeCanvas, restoreCanvas } from '@/pages/canvas/editor/persistence'
import {
  createScriptInputTemplate,
  scriptInputCandidates,
  scriptInputMention,
  scriptInputReferences,
  scriptInputSubmission,
  scriptModelsForInput,
} from '@/pages/canvas/editor/script/inputs'

function fixture() {
  const editor = createCanvasEditor()
  editor.commands.add('script', { x: 600, y: 100 })
  const source = editor.read().nodes[0]
  return { editor, source }
}

describe('script source inputs', () => {
  it('creates every editable template with saved edges without manufacturing media or tasks', () => {
    for (const kind of ['story', 'video', 'character'] as const) {
      const { editor, source } = fixture()
      const initial = editor.read()
      const plan = createScriptInputTemplate(initial, source.id, kind)
      expect(initial.nodes).toHaveLength(1)
      expect(initial.edges).toHaveLength(0)
      expect(plan.graph.nodes).toHaveLength(kind === 'character' ? 2 : 1)
      expect(plan.graph.nodes.every((node) => !node.data.result && !node.data.generation)).toBe(
        true,
      )
      editor.commands.setScript(source.id, plan.script, plan.graph)
      const restored = restoreCanvas(serializeCanvas(editor.read()))
      expect(restored.edges.map((edge) => edge.source)).toEqual(plan.inputIds)
      expect(restored.edges.every((edge) => edge.target === source.id)).toBe(true)
      expect(restored.nodes.find((node) => node.id === source.id)!.data.script!.brief).toBe(
        plan.script.brief,
      )
      expect(scriptInputSubmission(restored, source.id).canSubmit).toBe(kind === 'story')
      expect(
        scriptInputSubmission(restored, source.id).reason?.includes('添加图片或视频') ?? false,
      ).toBe(kind !== 'story')
      editor.commands.undo()
      expect(editor.read().nodes).toHaveLength(1)
      expect(editor.read().edges).toHaveLength(0)
    }
  })

  it('keeps text ordering canonical across save/reload and freezes all text into the effective brief', () => {
    const { editor, source } = fixture()
    const plan = createScriptInputTemplate(editor.read(), source.id, 'story')
    editor.commands.setScript(source.id, plan.script, plan.graph)
    editor.commands.add('text', { x: 10, y: 10 })
    const second = editor.read().nodes.at(-1)!
    editor.commands.edit(second.id, '第二份参考')
    editor.commands.renameNode(second.id, '补充')
    editor.commands.connect(second.id, source.id)
    editor.commands.reorderReferences(source.id, [second.id, plan.inputIds[0]])
    const restored = restoreCanvas(serializeCanvas(editor.read()))
    const references = scriptInputReferences(restored, source.id)
    expect(references.map((reference) => reference.nodeId)).toEqual([second.id, plan.inputIds[0]])
    expect(scriptInputMention(references[0])).toBe('@补充')
    expect(scriptInputSubmission(restored, source.id).brief).toBe(
      '参考文本 1（补充）\n第二份参考\n\n参考文本 2（故事参考）\n雨夜，一位旅人在车站收到一封没有署名的信。',
    )
    expect(restored.nodes.find((node) => node.id === source.id)!.data.script!.brief).not.toContain(
      '第二份参考',
    )
    editor.commands.removeEdges([references[0].edgeId])
    expect(scriptInputReferences(editor.read(), source.id)).toHaveLength(1)
    expect(editor.read().nodes.some((node) => node.id === second.id)).toBe(true)
  })

  it('allows only same-graph text/image/video/audio inputs and continues to reject script outputs', () => {
    const { editor, source } = fixture()
    for (const type of ['text', 'image', 'video', 'audio', 'script'] as const)
      editor.commands.add(type, { x: 0, y: 0 })
    const group: CanvasNode = {
      ...source,
      id: crypto.randomUUID(),
      type: 'group',
      data: { text: '', prompt: '', group: { members: [], color: '#9ca3af' } },
    }
    const state = { ...editor.read(), nodes: [...editor.read().nodes, group] }
    for (const node of state.nodes.filter((node) => node.id !== source.id)) {
      expect(canConnect(state, node.id, source.id)).toBe(
        ['text', 'image', 'video', 'audio'].includes(node.type),
      )
      expect(canConnect(state, source.id, node.id)).toBe(false)
    }
    expect(scriptInputCandidates(state, source.id).map((node) => node.type)).toEqual([
      'text',
      'image',
      'video',
      'audio',
    ])
    expect(canConnect(state, crypto.randomUUID(), source.id)).toBe(false)
    const image = state.nodes.find((node) => node.type === 'image')!
    editor.commands.connect(image.id, source.id)
    expect(scriptInputSubmission(editor.read(), source.id).reason).toContain('添加图片或视频')
    expect(
      scriptInputCandidates(editor.read(), source.id).some((node) => node.id === image.id),
    ).toBe(false)
    editor.commands.setWritable(false)
    editor.commands.reorderReferences(source.id, [image.id])
    editor.commands.removeEdges(editor.read().edges.map((edge) => edge.id))
    expect(editor.read().edges).toHaveLength(1)
  })

  it('blocks unresolved references and oversized combined input instead of silently dropping them', () => {
    const { editor, source } = fixture()
    const plan = createScriptInputTemplate(editor.read(), source.id, 'story')
    const combined: CanvasDocument = {
      nodes: [{ ...source, data: { ...source.data, script: plan.script } }, ...plan.graph.nodes],
      edges: plan.graph.edges,
    }
    const missing = { ...combined, nodes: [combined.nodes[0]] }
    expect(scriptInputSubmission(missing, source.id).reason).toContain('失效')
    const tooLong: CanvasNode = {
      ...combined.nodes[1],
      data: { text: '文'.repeat(8000), prompt: '' },
    }
    expect(
      scriptInputSubmission({ ...combined, nodes: [combined.nodes[0], tooLong] }, source.id).reason,
    ).toContain('8000')
  })
})

it('accepts ready image/video references and filters models by their actual pixel budget', () => {
  const { editor, source } = fixture()
  const plan = createScriptInputTemplate(editor.read(), source.id, 'character')
  editor.commands.setScript(source.id, plan.script, plan.graph)
  const state = editor.read()
  const nodes = state.nodes.map((node) =>
    node.type === 'image'
      ? {
          ...node,
          data: {
            ...node.data,
            result: {
              id: crypto.randomUUID(),
              kind: 'image' as const,
              url: '/owned-image',
              contentType: 'image/png' as const,
              createdAt: '2026-11-02T00:00:00Z',
              width: 64,
              height: 64,
              byteSize: 100,
            },
          },
        }
      : node,
  )
  const check = scriptInputSubmission({ ...state, nodes }, source.id)
  expect(check.canSubmit).toBe(true)
  expect(check.imageCount).toBe(2)
  const models = [
    { id: 'text', name: 'text', revision: '1', supportsImages: false, maxImages: 0 },
    { id: 'small', name: 'small', revision: '1', supportsImages: true, maxImages: 1 },
    { id: 'vision', name: 'vision', revision: '1', supportsImages: true, maxImages: 16 },
  ]
  expect(scriptModelsForInput(models, check.imageCount).map((model) => model.id)).toEqual([
    'vision',
  ])
  const videoNodes = nodes.map((node) =>
    node.type === 'image'
      ? {
          ...node,
          type: 'video' as const,
          data: {
            ...node.data,
            result: {
              ...node.data.result!,
              kind: 'video' as const,
              contentType: 'video/mp4' as const,
            },
          },
        }
      : node,
  )
  const native = scriptInputSubmission({ ...state, nodes: videoNodes }, source.id)
  expect(native.imageCount).toBe(0)
  expect(native.videoCount).toBe(2)
  expect(native.videoUnderstanding).toBe('native')
  const nativeModel = {
    id: 'gemini',
    name: 'Gemini',
    revision: '1',
    supportsImages: true,
    maxImages: 16,
    supportsVideos: true,
    maxVideos: 2,
  }
  expect(scriptModelsForInput([...models, nativeModel], 0, 2).map((model) => model.id)).toEqual([
    'gemini',
  ])
  const fallback = videoNodes.map((node) =>
    node.id === source.id
      ? {
          ...node,
          data: {
            ...node.data,
            scriptView: {
              mode: 'script' as const,
              hiddenColumns: [],
              filters: [],
              generator: { videoUnderstanding: 'frames' as const },
            },
          },
        }
      : node,
  )
  expect(scriptInputSubmission({ ...state, nodes: fallback }, source.id).imageCount).toBe(16)
  expect(scriptModelsForInput(models, 17)).toEqual([])
})
