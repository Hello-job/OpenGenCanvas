import { describe, expect, it } from 'vitest'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { createScriptDocument, createScriptShot } from '@/pages/canvas/editor/script/document'
import { scriptOutputGraph } from '@/pages/canvas/editor/script/outputs'
import {
  activeScriptMediaVersion,
  reconcileScriptMediaVersions,
  scriptMediaVersions,
  selectScriptMediaVersion,
} from '@/pages/canvas/editor/script/versions'
import {
  compatibleScriptOutputModels,
  scriptOutputEligibility,
} from '@/pages/canvas/editor/script/output-options'
import { selectModel, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { pruneMembers, replaceGroupMembers } from '@/pages/canvas/editor/groups/membership'
import { groupPolicy } from '@/pages/canvas/editor/groups/policy'
import { builtinModels } from '@tests/fixtures/models'

function fixture() {
  const doc = createScriptDocument()
  doc.shots[0].description = '两人并肩走入车站'
  doc.shots[0].imagePrompt = '电影画面'
  doc.shots[0].videoPrompt = '缓慢向前移动'
  const source: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'script',
    schemaVersion: 1,
    name: '车站',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', script: doc },
  }
  const graph = scriptOutputGraph(source, { nodes: [source], edges: [] }, 'image', undefined, [], {
    grouped: true,
    promptMode: 'structured',
  })
  const node = graph.graph.nodes.find((item) => item.id === graph.outputs[0])!
  const media = {
    id: crypto.randomUUID(),
    contentType: 'image/png' as const,
    url: '/api/v1/image-assets/real',
    byteSize: 100,
    width: 640,
    height: 360,
    createdAt: '2026-11-02T00:00:00Z',
  }
  node.data.result = media
  const current = { nodes: [source, ...graph.graph.nodes], edges: graph.graph.edges }
  const model: ModelTemplate = {
    ...builtinModels.find((item) => item.kind === 'video')!,
    canGenerate: true,
    minImages: 1,
    maxImages: 1,
    minVideos: 0,
    fields: [
      {
        key: 'duration',
        label: '时长',
        kind: 'range',
        min: 1,
        max: 15,
        step: 1,
        default: 5,
        unit: ' 秒',
      },
    ],
  }
  const settings = selectModel(undefined, model)
  return { source, doc, node, graph, current, model, settings, media }
}

describe('script media versions', () => {
  it('uses shot-specific character images and requires every referenced shot override when the shared image is empty', () => {
    const f = fixture(),
      roleId = crypto.randomUUID(),
      shot = f.doc.shots[0]
    const secondImage = { ...f.media, id: crypto.randomUUID() }
    f.doc.assets = [{ id: roleId, kind: 'character', name: '旅人', description: '旧外套' }]
    f.source.data.scriptAssets = [f.media, secondImage]
    shot.assetIds = [roleId]
    shot.characterImages = { [roleId]: { assetId: f.media.id, imageNodeId: f.node.id } }
    const offscreen = {
      ...createScriptShot(),
      description: '车站空镜',
      dialogueLines: [
        {
          id: crypto.randomUUID(),
          kind: 'voiceover' as const,
          characterRef: roleId,
          text: '即将到站',
        },
      ],
    }
    f.doc.shots.push(offscreen)
    const options = { shotIds: [shot.id], promptMode: 'structured' as const, settings: f.settings }
    expect(
      scriptOutputEligibility(f.source, f.current, 'video', f.model, options).errors.join(),
    ).toContain('全部资产')
    f.doc.shots[1] = { ...offscreen, characterImages: { [roleId]: { assetId: secondImage.id } } }
    expect(scriptOutputEligibility(f.source, f.current, 'video', f.model, options).errors).toEqual(
      [],
    )
    f.node.data.result = { ...f.media, id: crypto.randomUUID() }
    const result = scriptOutputGraph(f.source, f.current, 'video', f.model, [f.model], options)
    expect(
      imageInput(
        { nodes: [...f.current.nodes, ...result.graph.nodes], edges: result.graph.edges },
        [f.model],
        result.outputs[0],
      ).inputAssetIds,
    ).toEqual([f.media.id])
    expect(result.graph.edges[0].source).not.toBe(f.node.id)
    f.doc.shots[1].characterImages![roleId] = null
    expect(
      scriptOutputEligibility(f.source, f.current, 'video', f.model, options).errors.join(),
    ).toContain('全部资产')
    f.doc.shots[1].characterImages![roleId] = { assetId: secondImage.id }
    f.doc.assets.push({
      id: crypto.randomUUID(),
      kind: 'character',
      name: '无人引用的角色',
      description: '',
    })
    expect(
      scriptOutputEligibility(f.source, f.current, 'video', f.model, options).errors.join(),
    ).toContain('无人引用的角色')
  })
  it('keeps pending output identity after its group is removed or its membership changes', () => {
    const f = fixture()
    f.source.data.scriptView = f.graph.scriptView
    const moved = f.current.nodes.filter((node) => node.type !== 'group')
    expect(reconcileScriptMediaVersions(f.source, moved)!.mediaVersions[0].assetId).toBe(f.media.id)
    f.node.data.result = undefined
    expect(reconcileScriptMediaVersions(f.source, moved)).toBeNull()
    expect(f.source.data.scriptView.outputBindings).toEqual([
      expect.objectContaining({ nodeId: f.node.id, shotId: f.doc.shots[0].id, kind: 'image' }),
    ])
  })
  it('archives real media once and keeps an explicit active version across node reruns and deletion', () => {
    const f = fixture(),
      shotId = f.doc.shots[0].id,
      old = f.media
    f.source.data.scriptView = reconcileScriptMediaVersions(f.source, f.current.nodes)!
    expect(reconcileScriptMediaVersions(f.source, f.current.nodes)).toBeNull()
    f.source.data.scriptView = selectScriptMediaVersion(
      f.source,
      f.current.nodes,
      shotId,
      'image',
      old.id,
    )
    f.source.data.scriptAssets = [old]
    f.node.data.result = { ...old, id: crypto.randomUUID(), createdAt: '2026-11-02T01:00:00Z' }
    const versions = scriptMediaVersions(f.source, f.current.nodes, shotId, 'image')
    expect(versions).toHaveLength(2)
    expect(versions.find((item) => item.isActive)!.id).toBe(old.id)
    f.source.data.scriptView = reconcileScriptMediaVersions(f.source, f.current.nodes)!
    const removed = f.current.nodes.filter((node) => node.id !== f.node.id)
    const active = activeScriptMediaVersion(f.source, removed, shotId, 'image')!
    expect(active.media?.id).toBe(old.id)
    expect(active.node).toBeUndefined()
    expect(f.doc.revision).toBe(1)
    expect(f.source.data.scriptView.mediaVersions?.some((item) => 'url' in item)).toBe(false)
    expect(() =>
      selectScriptMediaVersion(f.source, removed, shotId, 'image', f.node.data.result!.id),
    ).toThrow('素材不可用')
  })
  it('does not turn pending nodes, other scripts or layered previews into versions', () => {
    const f = fixture()
    const id = f.doc.shots[0].id
    expect(
      scriptMediaVersions({ ...f.source, id: crypto.randomUUID() }, f.current.nodes, id, 'image'),
    ).toEqual([])
    f.node.data.result = undefined
    expect(reconcileScriptMediaVersions(f.source, f.current.nodes)).toBeNull()
  })
  it('pins a selected historical image version into video input and records its lineage', () => {
    const f = fixture(),
      shotId = f.doc.shots[0].id,
      old = f.media
    f.source.data.scriptView = selectScriptMediaVersion(
      f.source,
      f.current.nodes,
      shotId,
      'image',
      old.id,
    )
    f.source.data.scriptAssets = [old]
    f.node.data.result = { ...old, id: crypto.randomUUID() }
    const result = scriptOutputGraph(f.source, f.current, 'video', f.model, [f.model], {
      grouped: true,
      promptMode: 'composed',
      settings: f.settings,
      imageVersionIds: { [shotId]: old.id },
      durations: { [shotId]: 8 },
    })
    const combined = {
      nodes: [...f.current.nodes, ...result.graph.nodes],
      edges: [...f.current.edges, ...result.graph.edges],
    }
    const input = imageInput(combined, [f.model], result.outputs[0])
    expect(input.inputAssetIds).toEqual([old.id])
    expect(input.parameters.duration).toBe(8)
    expect(f.doc.shots[0].duration).toBe(5)
    const group = result.graph.nodes.find((node) => node.id === result.groupId)!
    expect(group.data.group!.scriptSource!.sourceImageVersionIds).toEqual([old.id])
    expect(result.graph.edges.every((edge) => edge.source !== f.node.id)).toBe(true)
    const video = result.graph.nodes.find((node) => node.id === result.outputs[0])!
    video.data.result = { ...old, id: crypto.randomUUID(), contentType: 'video/mp4' }
    expect(
      scriptMediaVersions(f.source, combined.nodes, shotId, 'video')[0].sourceImageVersionId,
    ).toBe(old.id)
    const switched = selectScriptMediaVersion(
      f.source,
      combined.nodes,
      shotId,
      'video',
      video.data.result.id,
    )
    expect(switched.activeVersions![0].imageVersionId).toBe(old.id)
    expect(switched.activeVersions![0].videoVersionId).toBe(video.data.result.id)
  })
  it('counts unique media references including reference frames and checks per-shot duration rules', () => {
    const f = fixture(),
      shot = f.doc.shots[0],
      media = f.node.data.result!
    f.doc.assets = [
      {
        id: crypto.randomUUID(),
        kind: 'character',
        name: '旅人',
        description: '大衣',
        assetId: media.id,
      },
    ]
    shot.assetIds = [f.doc.assets[0].id]
    shot.referenceFrame = { assetId: media.id, imageNodeId: f.node.id }
    const options = { settings: f.settings, promptMode: 'structured' as const }
    expect(
      scriptOutputEligibility(f.source, f.current, 'video', f.model, options).shots[0]
        .referenceCount,
    ).toBe(1)
    const incompatible = { ...f.model, id: crypto.randomUUID(), maxImages: 0 }
    expect(
      compatibleScriptOutputModels(f.source, f.current, 'video', [f.model, incompatible], options),
    ).toEqual([f.model])
    expect(
      scriptOutputEligibility(f.source, f.current, 'video', f.model, {
        ...options,
        durations: { [shot.id]: 20 },
      }).errors.join(),
    ).toContain('20 秒')
    expect(
      scriptOutputEligibility(
        f.source,
        f.current,
        'video',
        { ...f.model, revision: 'new-revision' },
        options,
      ).errors.join(),
    ).toContain('模型版本已改变')
    expect(
      scriptOutputEligibility(f.source, f.current, 'video', undefined, options).errors,
    ).toContain('请选择模型')
    const result = scriptOutputGraph(f.source, f.current, 'video', f.model, [f.model], options)
    expect(result.graph.edges).toHaveLength(1)
    expect(
      imageInput(
        { nodes: [...f.current.nodes, ...result.graph.nodes], edges: result.graph.edges },
        [f.model],
        result.outputs[0],
      ).inputAssetIds,
    ).toEqual([media.id])
  })
  it('keeps lineage aligned on reorder/removal and validates clipboard metadata', () => {
    const f = fixture()
    const group = f.graph.graph.nodes.find((node) => node.type === 'group')!
    const second = crypto.randomUUID(),
      secondShot = crypto.randomUUID(),
      firstVersion = crypto.randomUUID(),
      secondVersion = crypto.randomUUID()
    group.data.group!.members.push(second)
    group.data.group!.scriptSource!.kind = 'video'
    group.data.group!.scriptSource!.itemIds.push(secondShot)
    group.data.group!.scriptSource!.sourceImageVersionIds = [firstVersion, secondVersion]
    const reversed = replaceGroupMembers(
      group.data.group!,
      [...group.data.group!.members].reverse(),
    )
    expect(reversed.scriptSource!.sourceImageVersionIds).toEqual([secondVersion, firstVersion])
    const pruned = pruneMembers(group, new Set([group.data.group!.members[0]]))
    expect(pruned.data.group!.scriptSource!.itemIds).toEqual([secondShot])
    expect(pruned.data.group!.scriptSource!.sourceImageVersionIds).toEqual([secondVersion])
    expect(
      groupPolicy.clipboard?.(pruned.data, [])?.group?.scriptSource?.sourceImageVersionIds,
    ).toEqual([secondVersion])
    pruned.data.group!.scriptSource!.sourceImageVersionIds = []
    expect(groupPolicy.clipboard?.(pruned.data, [])).toBeNull()
  })
})
