import { describe, expect, it } from 'vitest'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { createScriptDocument, createScriptShot } from '@/pages/canvas/editor/script/document'
import { videoFromScriptImageGroup } from '@/pages/canvas/editor/script/video-from-group'
import { selectModel, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { builtinModels } from '@tests/fixtures/models'

function fixture() {
  const doc = createScriptDocument()
  doc.style = '电影'
  const asset = {
    id: crypto.randomUUID(),
    kind: 'character' as const,
    name: '旅人',
    description: '旧外套',
  }
  doc.assets = [asset]
  doc.shots = [
    {
      ...createScriptShot(),
      description: '旅人入站',
      camera: '推进',
      videoPrompt: '@旅人缓慢走动',
      assetIds: [asset.id],
    },
    {
      ...createScriptShot(),
      description: '旅人在窗前挥手',
      dialogue: '再见',
      duration: 6,
      assetIds: [asset.id],
    },
    { ...createScriptShot(), description: '尚未生成图片', assetIds: [asset.id] },
  ]
  const script: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'script',
    schemaVersion: 1,
    name: '车站',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', script: doc },
  }
  const frame = (name: string, ready: boolean): CanvasNode => ({
    id: crypto.randomUUID(),
    type: 'image',
    schemaVersion: 1,
    name,
    position: { x: 1000, y: 0 },
    data: {
      text: '',
      prompt: '',
      ...(ready
        ? {
            result: {
              id: crypto.randomUUID(),
              url: '/api/v1/image-assets/fixture',
              width: 320,
              height: 180,
              contentType: 'image/png',
              byteSize: 100,
              createdAt: '2026-11-02T00:00:00Z',
            },
          }
        : {}),
    },
  })
  const first = frame('镜头1', true),
    second = frame('镜头2', true),
    pending = frame('镜头3', false)
  const group: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'group',
    schemaVersion: 1,
    name: '分镜组',
    position: { x: 900, y: 0 },
    size: { width: 1400, height: 600 },
    data: {
      text: '',
      prompt: '',
      group: {
        color: '#9ca3af',
        members: [second.id, pending.id, first.id],
        scriptSource: {
          nodeId: script.id,
          revision: 1,
          sequence: 2,
          kind: 'image',
          itemIds: [doc.shots[1].id, doc.shots[2].id, doc.shots[0].id],
        },
      },
    },
  }
  const model: ModelTemplate = {
    ...builtinModels.find((item) => item.kind === 'video')!,
    id: crypto.randomUUID(),
    canGenerate: true,
    minImages: 1,
    maxImages: 1,
    minVideos: 0,
    maxVideos: 0,
  }
  const settings = selectModel(undefined, model)
  const current = { nodes: [script, group, first, second, pending], edges: [] }
  return { script, doc, group, first, second, pending, model, settings, current }
}

describe('videos from completed storyboard frames', () => {
  it('uses only actual completed frames and matches stable shot IDs in current script order', () => {
    const f = fixture()
    const result = videoFromScriptImageGroup(f.group, f.current, f.model, f.settings, [f.model])
    expect(result.outputs).toHaveLength(2)
    const group = result.graph.nodes.find((node) => node.id === result.groupId)!
    expect(group.data.group!.scriptSource!.itemIds).toEqual([f.doc.shots[0].id, f.doc.shots[1].id])
    expect(group.data.group!.scriptSource!.sourceImageVersionIds).toEqual([
      f.first.data.result!.id,
      f.second.data.result!.id,
    ])
    expect(
      result.graph.edges.every((edge) => edge.source !== f.first.id && edge.source !== f.second.id),
    ).toBe(true)
    for (const [index, id] of result.outputs.entries()) {
      const node = result.graph.nodes.find((item) => item.id === id)!
      const incoming = result.graph.edges.filter((edge) => edge.target === id)
      expect(incoming).toEqual([
        expect.objectContaining({
          source: result.graph.nodes.find(
            (item) =>
              item.type === 'image' &&
              item.data.result?.id === (index ? f.second : f.first).data.result!.id,
          )!.id,
          order: 0,
        }),
      ])
      const input = imageInput(
        { nodes: [...f.current.nodes, ...result.graph.nodes], edges: result.graph.edges },
        [f.model],
        id,
      )
      expect(input.inputAssetIds).toEqual([(index ? f.second : f.first).data.result!.id])
      expect(input.parameters.duration).toBe(index ? 6 : 5)
      expect(node.data.prompt).toContain('以[image 1]作为首帧')
    }
    expect(result.graph.nodes.filter((node) => node.type === 'image')).toHaveLength(2)
    expect(result.graph.nodes.find((node) => node.id === result.outputs[1])!.data.prompt).toContain(
      '再见',
    )
  })
  it('blocks obsolete image groups but ignores unrelated sources and video groups', () => {
    const f = fixture()
    const newer = {
      ...f.group,
      id: crypto.randomUUID(),
      data: {
        ...f.group.data,
        group: {
          ...f.group.data.group!,
          scriptSource: { ...f.group.data.group!.scriptSource!, sequence: 3 },
        },
      },
    }
    expect(() =>
      videoFromScriptImageGroup(
        f.group,
        { ...f.current, nodes: [...f.current.nodes, newer] },
        f.model,
        f.settings,
        [f.model],
      ),
    ).toThrow('新版本替代')
    newer.data.group.scriptSource.kind = 'video'
    expect(
      videoFromScriptImageGroup(
        f.group,
        { ...f.current, nodes: [...f.current.nodes, newer] },
        f.model,
        f.settings,
        [f.model],
      ).outputs,
    ).toHaveLength(2)
    newer.data.group.scriptSource.kind = 'image'
    newer.data.group.scriptSource.nodeId = crypto.randomUUID()
    expect(
      videoFromScriptImageGroup(
        f.group,
        { ...f.current, nodes: [...f.current.nodes, newer] },
        f.model,
        f.settings,
        [f.model],
      ).outputs,
    ).toHaveLength(2)
  })
  it('skips removed-shot mappings and pending frames without inventing replacements', () => {
    const f = fixture()
    f.doc.shots = f.doc.shots.filter((shot) => shot.id !== f.doc.shots[0].id)
    const result = videoFromScriptImageGroup(f.group, f.current, f.model, f.settings, [f.model])
    expect(result.outputs).toHaveLength(1)
    expect(
      result.graph.nodes.find((node) => node.id === result.graph.edges[0].source)!.data.result!.id,
    ).toBe(f.second.data.result!.id)
    f.doc.shots = [f.doc.shots[1]]
    expect(() =>
      videoFromScriptImageGroup(f.group, f.current, f.model, f.settings, [f.model]),
    ).toThrow('尚无与镜头匹配')
    const fresh = fixture()
    fresh.first.data.result = undefined
    fresh.second.data.result = undefined
    expect(() =>
      videoFromScriptImageGroup(fresh.group, fresh.current, fresh.model, fresh.settings, [
        fresh.model,
      ]),
    ).toThrow('尚无与镜头匹配')
  })
  it('does not treat a layered image preview as a completed raster frame', () => {
    const f = fixture()
    f.first.data.layerComposition = {
      version: 1,
      taskId: crypto.randomUUID(),
      width: 320,
      height: 180,
      layers: [
        {
          id: crypto.randomUUID(),
          assetId: f.first.data.result!.id,
          name: '底图',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          rotation: 0,
          opacity: 1,
          flipX: false,
          flipY: false,
          visible: true,
        },
      ],
    }
    const result = videoFromScriptImageGroup(f.group, f.current, f.model, f.settings, [f.model])
    expect(result.outputs).toHaveLength(1)
    expect(
      result.graph.nodes.find((node) => node.id === result.graph.edges[0].source)!.data.result!.id,
    ).toBe(f.second.data.result!.id)
  })
  it('requires single-image video capability and preserves valid short motion text despite long asset descriptions', () => {
    const f = fixture()
    for (const patch of [
      { canGenerate: false },
      { maxImages: 0 },
      { minImages: 2 },
      { minVideos: 1 },
      { kind: 'image' as const },
    ]) {
      expect(() =>
        videoFromScriptImageGroup(f.group, f.current, { ...f.model, ...patch }, f.settings, [
          f.model,
        ]),
      ).toThrow('图片输入的视频模型')
    }
    f.doc.assets[0].description = '长'.repeat(4000)
    const model = { ...f.model, promptLimit: 500 }
    const result = videoFromScriptImageGroup(f.group, f.current, model, f.settings, [model])
    expect(result.outputs).toHaveLength(2)
    expect(
      result.graph.nodes.find((node) => node.id === result.outputs[0])!.data.prompt,
    ).not.toContain('长')
  })
})
