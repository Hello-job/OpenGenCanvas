import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { canConnect, type CanvasNode } from '@/pages/canvas/editor/document'
import {
  canvasDiff,
  copyCanvasSnapshot,
  restoreCanvas,
  serializeCanvas,
} from '@/pages/canvas/editor/persistence'
import { cloneGraph } from '@/pages/canvas/editor/selection'
import {
  changeScript,
  bindScriptMedia,
  composeScript,
  createScriptDocument,
  readScriptDocument,
  scriptPromptsCurrent,
  scriptCSV,
} from '@/pages/canvas/editor/script/document'
import { prepareScriptAssets, scriptOutputGraph } from '@/pages/canvas/editor/script/outputs'
import {
  parseScriptDraft,
  parseScriptOperation,
  scriptDraftPrompt,
} from '@/pages/canvas/editor/script/ai'
import { builtinModels } from '@tests/fixtures/models'
import type { MediaAsset } from '@/types/media'

function fixture() {
  const media: MediaAsset = {
    id: crypto.randomUUID(),
    url: '/api/v1/image-assets/test',
    width: 100,
    height: 100,
    contentType: 'image/png',
    byteSize: 100,
    createdAt: '2026-11-01T00:00:00Z',
  }
  const doc = createScriptDocument()
  doc.brief = '清晨的咖啡馆'
  doc.style = '写实电影'
  doc.shots[0].description = '女孩在窗前喝咖啡'
  doc.shots[0].dialogue = '早上好'
  doc.shots[0].camera = '缓慢推进'
  const image: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'image',
    schemaVersion: 1,
    name: '角色图',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', result: media },
  }
  doc.assets = [
    {
      id: crypto.randomUUID(),
      kind: 'character',
      name: '女孩',
      description: '短发，白衬衫',
      assetId: media.id,
      imageNodeId: image.id,
    },
  ]
  doc.shots[0].assetIds = [doc.assets[0].id]
  const source: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'script',
    schemaVersion: 1,
    name: '脚本',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', script: doc, scriptAssets: [media] },
  }
  return { source, doc, image, media }
}

describe('script workflow', () => {
  it('composes distinct image/video prompts and blocks stale or replaced reference assets', () => {
    const { source, doc, image } = fixture()
    const composed = composeScript(doc, [source, image])
    expect(composed.shots[0].imagePrompt).toContain('角色：@女孩。')
    expect(composed.shots[0].imagePrompt).toContain('对白与旁白：- 早上好。')
    expect(composed.shots[0].imagePrompt).toContain('镜头规格：5 秒。')
    expect(composed.shots[0].videoPrompt).toContain('时序规格：5 秒。')
    expect(composed.shots[0].videoPrompt).toContain('早上好')
    expect(scriptPromptsCurrent(composed, [source, image])).toBe(true)
    expect(
      scriptPromptsCurrent(changeScript(composed, { ...composed, style: '水彩' }), [source, image]),
    ).toBe(false)
    const replaced = {
      ...image,
      data: { ...image.data, result: { ...image.data.result!, id: crypto.randomUUID() } },
    }
    expect(scriptPromptsCurrent(composed, [source, replaced])).toBe(false)
    expect(() => composeScript(doc, [])).toThrow('参考资产尚未就绪')
  })
  it('requires every shot to have content, and permits shots without image assets', () => {
    const doc = createScriptDocument()
    expect(() => composeScript(doc, [])).toThrow('画面描述')
    doc.shots[0].description = '海边日出'
    expect(scriptPromptsCurrent(composeScript(doc, []), [])).toBe(true)
    doc.shots[0].description = 'x'.repeat(4001)
    expect(readScriptDocument(doc)).toBeNull()
  })
  it('retains script metadata for refresh and strips it from incremental API writes', () => {
    const { source, image } = fixture(),
      editor = createCanvasEditor()
    editor.document.setState({ nodes: [source, image] })
    const saved = serializeCanvas(editor.read())
    // Server responses supplement authorized metadata; it is never part of the writable data.
    saved.nodes[0] = { ...saved.nodes[0], scriptAssets: source.data.scriptAssets }
    const restored = restoreCanvas(saved)
    expect(restored.nodes[0].data.script).toEqual(source.data.script)
    expect(restored.nodes[0].data.scriptAssets).toEqual(source.data.scriptAssets)
    const batch = canvasDiff(
      { ...saved, nodes: [] },
      saved,
      { sessionId: 'page', generation: 1 },
      1,
    )!
    expect(batch.nodes.create[0].scriptAssets).toBeUndefined()
    expect(batch.nodes.create[0].data.script!.assets[0].assetId).toBe(image.data.result!.id)
  })
  it('remaps linked image nodes and removes pending AI requests when copying', () => {
    const { source, image, doc } = fixture()
    doc.draft = {
      requestId: crypto.randomUUID(),
      modelId: crypto.randomUUID(),
      modelRevision: '1',
      text: 'draft',
      baseRevision: 1,
    }
    const graph = cloneGraph({ nodes: [source, image], edges: [] }, { x: 50, y: 50 })
    expect(graph.nodes[0].data.script!.assets[0].imageNodeId).toBe(graph.nodes[1].id)
    expect(graph.nodes[0].data.script!.draft).toBeUndefined()
    const editor = createCanvasEditor()
    editor.document.setState({ nodes: [source, image] })
    const copied = copyCanvasSnapshot(editor.snapshot())
    expect(copied.nodes[0].data.script!.assets[0].imageNodeId).toBe(copied.nodes[1].id)
    expect(copied.nodes[0].data.script!.draft).toBeUndefined()
  })
  it('creates ordered independent media drafts with references, but never executes them', () => {
    const { source, image, doc } = fixture()
    source.data.script = composeScript(doc, [source, image])
    const output = scriptOutputGraph(
      source,
      { nodes: [source, image], edges: [] },
      'image',
      builtinModels.find((m) => m.kind === 'image'),
    )
    expect(output.outputs).toHaveLength(1)
    const result = output.graph.nodes.find((n) => n.id === output.outputs[0])!
    expect(result.data.prompt).toContain('角色「女孩」参考[image 1]')
    expect(result.data.prompt).toContain('角色：[image 1]。')
    expect(result.data.promptParts).toContainEqual({ type: 'reference', nodeId: image.id })
    expect(output.graph.edges[0]).toMatchObject({ source: image.id, target: result.id, order: 0 })
    const second = scriptOutputGraph(
      source,
      {
        nodes: [source, image, ...output.graph.nodes],
        edges: output.graph.edges,
      },
      'video',
    )
    expect(
      second.graph.nodes.every((n) =>
        output.graph.nodes.every(
          (existing) =>
            n.position.x !== existing.position.x || n.position.y !== existing.position.y,
        ),
      ),
    ).toBe(true)
    expect(canConnect({ nodes: [source, image], edges: [] }, source.id, image.id)).toBe(false)
    expect(canConnect({ nodes: [source, image], edges: [] }, image.id, source.id)).toBe(true)
  })
  it('adds only missing asset drafts and saves their links atomically with the script', () => {
    const { source, doc, image } = fixture()
    doc.assets.push({
      id: crypto.randomUUID(),
      kind: 'scene',
      name: '咖啡馆',
      description: '落地窗',
    })
    const prepared = prepareScriptAssets(source, [source, image])
    expect(prepared.graph.nodes).toHaveLength(1)
    expect(prepared.script.assets[1].imageNodeId).toBe(prepared.graph.nodes[0].id)
    const editor = createCanvasEditor()
    editor.document.setState({ nodes: [source, image] })
    editor.commands.setScript(source.id, prepared.script, prepared.graph)
    expect(editor.read().nodes).toHaveLength(3)
    editor.commands.undo()
    expect(editor.read().nodes).toHaveLength(2)
    expect(editor.read().nodes[0].data.script!.assets[1].imageNodeId).toBeUndefined()
    editor.commands.setWritable(false)
    expect(() => editor.commands.setScript(source.id, prepared.script)).toThrow('只读')
  })
  it('validates AI output, creates fresh IDs, and refuses dangling or duplicate asset keys', () => {
    const base = createScriptDocument(),
      shot = {
        duration: 5,
        description: '海边',
        shotSize: '远景',
        lighting: '日出',
        dialogue: '',
        sound: '海浪',
        camera: '推进',
        assetKeys: ['sea'],
      }
    const raw = {
      style: '写实',
      assets: [{ key: 'sea', kind: 'scene', name: '海边', description: '蓝色海岸' }],
      shots: [shot],
    }
    const parsed = parseScriptDraft('```json\n' + JSON.stringify(raw) + '\n```', base)
    expect(parsed.shots[0].assetIds).toEqual([parsed.assets[0].id])
    expect(parsed.shots[0].composed).toBe(false)
    expect(() =>
      parseScriptDraft(
        JSON.stringify({ ...raw, shots: [{ ...shot, assetKeys: ['other'] }] }),
        base,
      ),
    ).toThrow('引用无效')
    expect(() =>
      parseScriptDraft(JSON.stringify({ ...raw, assets: [raw.assets[0], raw.assets[0]] }), base),
    ).toThrow('资产字段无效')
  })
  it('merges recognized assets while preserving shot fields, identities and manual image bindings', () => {
    const { doc, image } = fixture()
    const before = structuredClone(doc)
    const request = {
      requestId: crypto.randomUUID(),
      modelId: crypto.randomUUID(),
      modelRevision: '1',
      text: 'extract',
      baseRevision: doc.revision,
      mode: 'assets' as const,
    }
    const result = parseScriptOperation(
      JSON.stringify({
        assets: [
          { key: 'girl', kind: 'character', name: '女孩', description: 'AI proposed overwrite' },
          { key: 'cafe', kind: 'scene', name: '咖啡馆', description: '窗边的木桌' },
        ],
        shots: [{ id: doc.shots[0].id, assetKeys: ['girl', 'cafe'] }],
      }),
      doc,
      request,
    )
    expect(result.assets[0]).toEqual(before.assets[0])
    expect(result.assets[0].imageNodeId).toBe(image.id)
    expect(result.shots[0]).toMatchObject({
      ...before.shots[0],
      assetIds: result.assets.map((a) => a.id),
      composed: false,
    })
    expect(doc).toEqual(before)
    expect(() =>
      parseScriptOperation(
        JSON.stringify({ assets: [], shots: [{ id: crypto.randomUUID(), assetKeys: [] }] }),
        doc,
        request,
      ),
    ).toThrow('资产引用无效')
    expect(scriptDraftPrompt(doc, 'assets')).not.toContain(image.data.result!.id)
  })
  it('applies valid prompt rows only to requested shots and retains failed row text as stale', () => {
    const { doc } = fixture()
    const second = {
      ...doc.shots[0],
      id: crypto.randomUUID(),
      imagePrompt: 'keep image',
      videoPrompt: 'keep video',
      composed: true,
    }
    const third = { ...second, id: crypto.randomUUID() }
    doc.shots.push(second, third)
    const request = {
      requestId: crypto.randomUUID(),
      modelId: crypto.randomUUID(),
      modelRevision: '1',
      text: 'recompute',
      baseRevision: doc.revision,
      mode: 'prompts' as const,
      shotIds: [doc.shots[0].id, second.id],
    }
    const raw = {
      shots: [
        { id: doc.shots[0].id, imagePrompt: '@女孩站在窗前', videoPrompt: '缓慢推进' },
        { id: second.id, imagePrompt: '', videoPrompt: 'incomplete' },
      ],
    }
    const result = parseScriptOperation(JSON.stringify(raw), doc, request)
    expect(result.shots[0]).toMatchObject({
      id: doc.shots[0].id,
      description: doc.shots[0].description,
      imagePrompt: '@女孩站在窗前',
      composed: true,
    })
    expect(result.shots[1]).toEqual({
      ...second,
      composed: false,
      imagePromptState: 'stale',
      videoPromptState: 'stale',
    })
    expect(result.shots[2]).toEqual(third)
    expect(() =>
      parseScriptOperation(
        JSON.stringify({ shots: [{ ...raw.shots[0], id: third.id }] }),
        doc,
        request,
      ),
    ).toThrow('未请求或重复')
    expect(() =>
      parseScriptOperation(JSON.stringify({ shots: [raw.shots[0], raw.shots[0]] }), doc, request),
    ).toThrow('未请求或重复')
    doc.draft = request
    expect(readScriptDocument(doc)?.draft).toEqual(request)
    expect(readScriptDocument({ ...doc, draft: { ...request, shotIds: [] } })).toBeNull()
    expect(readScriptDocument({ ...doc, draft: { ...request, mode: 'assets' } })).toBeNull()
    expect(() => scriptDraftPrompt(doc, 'prompts', Array(21).fill(second.id))).toThrow('1–20')
  })
  it('compiles aliases to actual deduplicated image order while keeping quoted dialogue literal', () => {
    const { source, doc, image, media } = fixture()
    const otherMedia = { ...media, id: crypto.randomUUID() }
    const otherImage = {
      ...image,
      id: crypto.randomUUID(),
      data: { ...image.data, result: otherMedia },
    }
    const prop = {
      id: crypto.randomUUID(),
      kind: 'prop' as const,
      name: '杯子',
      description: '',
      assetId: otherMedia.id,
    }
    const alias = { ...doc.assets[0], id: crypto.randomUUID(), name: '小雅' }
    doc.assets.push(prop, alias)
    doc.shots[0].assetIds = [prop.id, alias.id, doc.assets[0].id]
    doc.shots[0].imagePrompt = `@杯子由@女孩拿着，@小雅说：“@女孩你好”。@${prop.id}`
    doc.shots[0].videoPrompt = doc.shots[0].imagePrompt
    doc.shots[0].composed = true
    source.data.scriptAssets = [media, otherMedia]
    const { graph, outputs } = scriptOutputGraph(
      source,
      { nodes: [source, image, otherImage], edges: [] },
      'video',
    )
    const output = graph.nodes.find((n) => n.id === outputs[0])!
    expect(graph.edges.map((e) => e.source)).toEqual([otherImage.id, image.id])
    expect(output.data.prompt).toContain(
      '[image 1]由[image 2]拿着，[image 2]说：“@女孩你好”。[image 1]',
    )
  })
  it('resolves prompt-only mentions per track and blocks unavailable referenced media', () => {
    const { source, doc, image, media } = fixture()
    const propMedia = { ...media, id: crypto.randomUUID() }
    const propImage = {
      ...image,
      id: crypto.randomUUID(),
      data: { ...image.data, result: propMedia },
    }
    const prop = {
      id: crypto.randomUUID(),
      kind: 'prop' as const,
      name: '手提箱',
      description: '',
      assetId: propMedia.id,
    }
    doc.assets.push(prop)
    doc.shots[0] = {
      ...doc.shots[0],
      composed: true,
      imagePrompt: '@女孩说：“@手提箱”',
      videoPrompt: '@女孩提起@手提箱',
    }
    const document = { nodes: [source, image, propImage], edges: [] }
    expect(scriptPromptsCurrent(doc, document.nodes, [])).toBe(true)
    expect(scriptOutputGraph(source, document, 'image').graph.edges.map((e) => e.source)).toEqual([
      image.id,
    ])
    expect(scriptOutputGraph(source, document, 'video').graph.edges.map((e) => e.source)).toEqual([
      image.id,
      propImage.id,
    ])
    expect(scriptPromptsCurrent(doc, [source, image], [])).toBe(false)
  })
  it('binding current media for a refreshed prompt never makes other stale shots current', () => {
    const { doc, source, image } = fixture()
    const composed = composeScript(doc, [source, image])
    const second = { ...composed.shots[0], id: crypto.randomUUID() }
    composed.shots.push(second)
    const replacement = {
      ...image,
      data: { ...image.data, result: { ...image.data.result!, id: crypto.randomUUID() } },
    }
    const applied = bindScriptMedia(composed, [source, replacement], [], [composed.shots[0].id])
    expect(applied.assets[0].assetId).toBe(replacement.data.result.id)
    expect(applied.shots[0].composed).toBe(true)
    expect(applied.shots[1].composed).toBe(false)
    expect(scriptPromptsCurrent(applied, [source, replacement])).toBe(false)
  })
  it('escapes spreadsheet formulas and CSV quotes in user-authored script text', () => {
    const doc = createScriptDocument()
    doc.shots[0].description = '=HYPERLINK("bad")'
    expect(scriptCSV(doc)).toContain('"\'=HYPERLINK(""bad"")"')
  })
  it('merges receipt asset metadata without overwriting newer inputs or reviving deleted nodes', () => {
    const { source, media } = fixture(),
      editor = createCanvasEditor()
    source.data.scriptAssets = undefined
    editor.document.setState({ nodes: [source] })
    const receipt = {
      ...editor.snapshot().nodes[0],
      scriptAssets: [media, { ...media, id: crypto.randomUUID() }],
    }
    editor.commands.setScript(
      source.id,
      changeScript(source.data.script!, {
        ...source.data.script!,
        brief: 'new input while saving',
      }),
    )
    const before = editor.snapshot(),
      past = editor.read().past.length
    editor.receiveScriptAssets([receipt])
    expect(editor.read().nodes[0].data.scriptAssets).toEqual([media])
    expect(editor.read().nodes[0].data.script!.brief).toBe('new input while saving')
    expect(editor.snapshot()).toEqual(before)
    expect(editor.read().past).toHaveLength(past)
    editor.commands.removeNodes([source.id])
    editor.receiveScriptAssets([receipt])
    expect(editor.read().nodes).toHaveLength(0)
  })
})
