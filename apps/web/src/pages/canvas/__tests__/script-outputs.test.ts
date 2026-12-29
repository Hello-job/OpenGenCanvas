import { describe, expect, it } from 'vitest'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import {
  createScriptDocument,
  createScriptShot,
  scriptCSV,
} from '@/pages/canvas/editor/script/document'
import { prepareScriptAssets, scriptOutputGraph } from '@/pages/canvas/editor/script/outputs'
import { cloneGraph } from '@/pages/canvas/editor/selection'
import { pruneMembers, replaceGroupMembers } from '@/pages/canvas/editor/groups/membership'
import { builtinModels } from '@tests/fixtures/models'
import { selectModel } from '@opengencanvas/client/lib/models/parameters'

function fixture() {
  const doc = createScriptDocument()
  doc.brief = '车站告别'
  doc.style = '写实电影'
  doc.assets = [{ id: crypto.randomUUID(), kind: 'character', name: '旅人', description: '旧外套' }]
  doc.shots = [
    { ...createScriptShot(), description: '旅人走入车站', assetIds: [doc.assets[0].id] },
    createScriptShot(),
    { ...createScriptShot(), description: '旅人在窗前挥手', assetIds: [doc.assets[0].id] },
  ]
  const source: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'script',
    schemaVersion: 1,
    name: '告别',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', script: doc },
  }
  return { source, doc }
}

describe('script output selection and provenance', () => {
  it('creates a structured storyboard without requiring asset images or composed prompts', () => {
    const { source, doc } = fixture()
    const model = builtinModels.find((item) => item.kind === 'image')!
    const settings = selectModel(undefined, model)
    const first = scriptOutputGraph(
      source,
      { nodes: [source], edges: [] },
      'image',
      model,
      builtinModels,
      {
        shotIds: [doc.shots[2].id, doc.shots[0].id],
        promptMode: 'structured',
        grouped: true,
        settings,
        style: '水彩',
      },
    )
    expect(first.outputs).toHaveLength(2)
    expect(first.graph.edges).toEqual([])
    const group = first.graph.nodes.find((node) => node.id === first.groupId)!
    expect(group.data.group).toMatchObject({
      members: first.outputs,
      scriptSource: {
        nodeId: source.id,
        revision: doc.revision,
        kind: 'image',
        itemIds: [doc.shots[2].id, doc.shots[0].id],
        sequence: 1,
      },
    })
    const children = first.outputs.map((id) => first.graph.nodes.find((node) => node.id === id)!)
    expect(children[0].name).toContain('镜头 3')
    expect(children[0].data.prompt).toContain('旧外套')
    expect(children[0].data.prompt).toContain('水彩')
    expect(children[0].data.generation).toEqual(settings)
    expect(children[0].data.generation).not.toBe(settings)
    expect(doc.shots[0].composed).toBe(false)
    const second = scriptOutputGraph(
      source,
      { nodes: [source, ...first.graph.nodes], edges: [] },
      'image',
      model,
      builtinModels,
      {
        shotIds: [doc.shots[0].id],
        promptMode: 'structured',
        grouped: true,
      },
    )
    expect(
      second.graph.nodes.find((node) => node.id === second.groupId)!.data.group!.scriptSource!
        .sequence,
    ).toBe(2)
  })
  it('keeps derived names within the persisted name limit', () => {
    const { source, doc } = fixture()
    source.name = '片'.repeat(200)
    const result = scriptOutputGraph(
      source,
      { nodes: [source], edges: [] },
      'image',
      undefined,
      [],
      {
        shotIds: [doc.shots[0].id],
        promptMode: 'structured',
        grouped: true,
      },
    )
    expect(result.graph.nodes.every((node) => [...node.name].length <= 200)).toBe(true)
  })
  it('permits stale nonempty selected prompts without blocking on unrelated incomplete rows', () => {
    const { source, doc } = fixture()
    doc.shots[0].assetIds = []
    doc.shots[0].imagePrompt = '已有图片文本'
    doc.shots[0].videoPrompt = '已有视频文本'
    expect(
      scriptOutputGraph(source, { nodes: [source], edges: [] }, 'image', undefined, [], {
        shotIds: [doc.shots[0].id],
        promptMode: 'composed',
      }).outputs,
    ).toHaveLength(1)
    expect(() => scriptOutputGraph(source, { nodes: [source], edges: [] }, 'image')).toThrow(
      '请先完成',
    )
    expect(() =>
      scriptOutputGraph(source, { nodes: [source], edges: [] }, 'image', undefined, [], {
        shotIds: [],
      }),
    ).toThrow('有效的镜头')
    expect(() =>
      scriptOutputGraph(source, { nodes: [source], edges: [] }, 'image', undefined, [], {
        shotIds: [crypto.randomUUID()],
      }),
    ).toThrow('有效的镜头')
    expect(() =>
      scriptOutputGraph(source, { nodes: [source], edges: [] }, 'image', undefined, [], {
        shotIds: [doc.shots[0].id, doc.shots[0].id],
      }),
    ).toThrow('有效的镜头')
  })
  it('remaps copied source identities and prunes item provenance in parallel with members', () => {
    const { source, doc } = fixture()
    const result = scriptOutputGraph(
      source,
      { nodes: [source], edges: [] },
      'image',
      undefined,
      [],
      { shotIds: [doc.shots[0].id, doc.shots[2].id], promptMode: 'structured', grouped: true },
    )
    const group = result.graph.nodes.find((node) => node.id === result.groupId)!
    const pruned = pruneMembers(group, new Set([result.outputs[0]]))
    expect(pruned.data.group!.members).toEqual([result.outputs[1]])
    expect(pruned.data.group!.scriptSource).toMatchObject({
      nodeId: source.id,
      itemIds: [doc.shots[2].id],
    })
    const copied = cloneGraph(
      { nodes: [source, ...result.graph.nodes], edges: result.graph.edges },
      { x: 20, y: 20 },
    )
    const copiedSource = copied.nodes.find((node) => node.type === 'script')!
    expect(
      copied.nodes.find((node) => node.type === 'group')!.data.group!.scriptSource!.nodeId,
    ).toBe(copiedSource.id)
    const noSource = cloneGraph(result.graph, { x: 30, y: 30 })
    expect(
      noSource.nodes.find((node) => node.type === 'group')!.data.group!.scriptSource,
    ).toBeUndefined()
  })
  it('keeps provenance for reordered outputs and clears it for manual unrelated additions', () => {
    const { source, doc } = fixture()
    const result = scriptOutputGraph(
      source,
      { nodes: [source], edges: [] },
      'image',
      undefined,
      [],
      { shotIds: [doc.shots[0].id, doc.shots[2].id], promptMode: 'structured', grouped: true },
    )
    const group = result.graph.nodes.find((node) => node.id === result.groupId)!.data.group!
    expect(replaceGroupMembers(group, [...group.members].reverse()).scriptSource!.itemIds).toEqual([
      doc.shots[2].id,
      doc.shots[0].id,
    ])
    expect(
      replaceGroupMembers(group, [...group.members, crypto.randomUUID()]).scriptSource,
    ).toBeUndefined()
  })
  it('reuses eligible drafts, excludes running IDs and groups only newly created asset images', () => {
    const { source, doc } = fixture()
    const pending: CanvasNode = {
      id: crypto.randomUUID(),
      type: 'image',
      schemaVersion: 1,
      name: '旧资产节点',
      position: { x: 800, y: 0 },
      data: { text: '', prompt: '保留原输入' },
    }
    doc.assets[0].imageNodeId = pending.id
    doc.assets.push({ id: crypto.randomUUID(), kind: 'scene', name: '车站', description: '晨雾' })
    const prepared = prepareScriptAssets(source, [source, pending], undefined, [], {
      grouped: true,
    })
    expect(prepared.reused).toEqual([pending.id])
    expect(prepared.outputs).toHaveLength(2)
    expect(prepared.created).toHaveLength(1)
    expect(pending.data.prompt).toBe('保留原输入')
    const group = prepared.graph.nodes.find((node) => node.id === prepared.groupId)!
    expect(group.data.group!.members).toEqual(prepared.created)
    expect(group.data.group!.scriptSource).toMatchObject({
      itemIds: [doc.assets[1].id],
      revision: prepared.script.revision,
    })
    const onlyPending = prepareScriptAssets(source, [source, pending], undefined, [], {
      assetIds: [doc.assets[0].id],
      grouped: true,
    })
    expect(onlyPending.outputs).toEqual([pending.id])
    expect(onlyPending.graph.nodes).toEqual([])
    expect(() =>
      prepareScriptAssets(source, [source, pending], undefined, [], {
        assetIds: [doc.assets[0].id],
        skipNodeIds: [pending.id],
      }),
    ).toThrow('正在处理中')
  })
  it('exports shot references and the asset table with spreadsheet formula protection', () => {
    const { doc } = fixture()
    doc.assets[0].description = '\t=HYPERLINK("bad")'
    const csv = scriptCSV(doc)
    expect(csv.startsWith('\ufeff')).toBe(true)
    expect(csv).toContain('资产引用 ID')
    expect(csv).toContain(doc.assets[0].id)
    expect(csv).toContain('旅人')
    expect(csv).toContain('图片节点 ID')
    expect(csv).toContain("'\t=HYPERLINK")
  })
})
