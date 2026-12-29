import { builtinModels } from '@tests/fixtures/models'
import { createCanvasEditor } from '../editor/editor'
import { parseClipboardNode } from '../editor/clipboard'
import { isTimelineNode } from '../editor/video/timeline-node'
import { connectTimelineInput, timelineWorkspaceTarget } from '../editor/video/timeline-media'
import { expect, it } from 'vitest'
import { canAddConnected, type CanvasDocument, type CanvasNode } from '../editor/document'
import { canvasTimeline, simpleTimeline } from '../editor/video/timeline'
import type { MediaClip } from '@/components/video-editor/types'
import { createSubtitle } from '@/components/video-editor/utils/subtitles'

function mediaNode(id: string, type: 'video' | 'audio' | 'image' = 'video'): CanvasNode {
  const base = { id, url: '/media/' + id, byteSize: 1024, createdAt: '2026-01-01T00:00:00Z' }
  return {
    id,
    type,
    name: id,
    schemaVersion: 1,
    position: { x: 0, y: 0 },
    data: {
      text: '',
      prompt: '',
      result:
        type === 'audio'
          ? { ...base, contentType: 'audio/wav', width: 0, height: 0, durationMs: 1500 }
          : type === 'image'
            ? { ...base, contentType: 'image/png', width: 400, height: 300 }
            : { ...base, contentType: 'video/mp4', durationMs: 5000, width: 1280, height: 720 },
    },
  }
}
function documentWithMedia(): CanvasDocument {
  return {
    nodes: [
      mediaNode('editor'),
      mediaNode('still', 'image'),
      mediaNode('movie'),
      mediaNode('voice', 'audio'),
      mediaNode('other'),
    ],
    edges: ['still', 'movie', 'other'].map((source, i) => ({
      id: source,
      source,
      target: 'editor',
      order: 3 - i,
      derived: source === 'other',
    })),
  }
}

it('orders input assets by edge order and keeps derived and unrelated media available without connecting them', () => {
  const doc = documentWithMedia()
  const state = canvasTimeline(doc, 'editor')
  expect(state.sources.map((s) => s.id)).toEqual(['movie', 'still', 'editor', 'voice', 'other'])
  expect([...state.connected]).toEqual(['movie', 'still'])
  expect(state.own).toBe('editor')
  expect(state.project.clips).toEqual([])
  expect(doc.edges[0].source).toBe('still')
})

it('round trips legacy trim points, muted clips and replacement audio without shifting the next shot', () => {
  const doc = documentWithMedia()
  const timeline = [
    { assetId: 'movie', start: 1, end: 4, audioId: 'voice', mute: false },
    { assetId: 'still', start: 0, end: 2, mute: true },
  ]
  doc.nodes[0].data.authoring = { timeline }
  const { project, missing, sources } = canvasTimeline(doc, 'editor')
  expect(missing).toBe(false)
  expect(project.clips).toMatchObject([
    { kind: 'video', start: 0, in: 1, out: 4, muted: true, source: { kind: 'video', duration: 5 } },
    { kind: 'audio', start: 0, in: 0, out: 1.5, muted: false },
    { kind: 'video', start: 3, in: 0, out: 2, muted: true, source: { kind: 'image' } },
  ])
  const ids = new Set(sources.map((source) => source.id))
  expect(simpleTimeline(project, ids)).toEqual(timeline)
  const voice = project.clips[1] as MediaClip
  expect(
    simpleTimeline({ ...project, clips: [project.clips[0], { ...voice, start: 0.5 }] }, ids),
  ).toBeUndefined()
})

it('flags missing assets and keeps supported cuts without flattening local or advanced edits', () => {
  const doc = documentWithMedia()
  const cut = { assetId: 'movie', start: 1, end: 4, mute: false }
  doc.nodes[0].data.authoring = {
    timeline: [{ ...cut, assetId: 'removed' }, cut, { ...cut, audioId: 'removed' }],
  }
  const { project, missing } = canvasTimeline(doc, 'editor')
  expect(missing).toBe(true)
  const ids = new Set(['movie'])
  expect(simpleTimeline(project, ids)).toEqual([cut])
  expect(simpleTimeline(project, new Set())).toBeUndefined()
  expect(simpleTimeline({ ...project, frameRate: 25 }, ids)).toBeUndefined()
  expect(
    simpleTimeline(
      { ...project, clips: [...project.clips, createSubtitle('s', '字幕', 0, 1)] },
      ids,
    ),
  ).toBeUndefined()
  expect(
    simpleTimeline(
      {
        ...project,
        clips: Array.from({ length: 31 }, (_, i) => ({ ...project.clips[0], start: i * 3 })),
      },
      ids,
    ),
  ).toBeUndefined()
})

it('keeps an empty named editor through save, copy, reload and model initialization', () => {
  const editor = createCanvasEditor(builtinModels)
  const id = editor.commands.add(
    'video',
    { x: 500, y: 140 },
    undefined,
    undefined,
    'left-center',
    false,
    'timeline',
  )!
  editor.commands.renameNode(id, '片头')
  editor.commands.initializeModels()
  const original = editor.read().nodes[0]
  expect(isTimelineNode(original)).toBe(true)
  expect(original.position).toEqual({ x: 500, y: 0 })
  expect(original.data.generation).toBeUndefined()
  const saved = editor.snapshot()
  expect(saved.nodes[0].size).toEqual({ width: 420, height: 280 })
  expect(saved.nodes[0].data.authoring).toEqual({})
  editor.commands.load(JSON.parse(JSON.stringify(saved)))
  editor.commands.initializeModels()
  expect(isTimelineNode(editor.read().nodes[0])).toBe(true)
  expect(editor.snapshot().nodes).toEqual(saved.nodes)
  const copy = parseClipboardNode(
    JSON.stringify({ format: 'opengencanvas-node-v1', node: original }),
  )
  expect(isTimelineNode(copy ?? undefined)).toBe(true)
  expect(isTimelineNode({ ...original, data: { text: '', prompt: '' } })).toBe(false)
})

it('creates an editor together with its input in one undo step and checks both connection directions', () => {
  const editor = createCanvasEditor()
  const picture = mediaNode('picture', 'image')
  editor.commands.insertNode(picture)
  const id = editor.commands.add(
    'video',
    { x: 600, y: 100 },
    picture.id,
    undefined,
    'left-center',
    false,
    'timeline',
  )!
  expect(editor.read().edges).toMatchObject([{ source: picture.id, target: id }])
  expect(editor.read().selectedId).toBe(id)
  expect(canAddConnected(editor.read(), 'audio', undefined, id)).toBe(true)
  expect(canAddConnected(editor.read(), 'image', undefined, id)).toBe(true)
  expect(canAddConnected(editor.read(), 'video', undefined, id)).toBe(true)
  expect(canAddConnected(editor.read(), 'text', undefined, id)).toBe(false)
  expect(canAddConnected(editor.read(), 'video', id)).toBe(true)
  expect(canAddConnected(editor.read(), 'video', id, undefined, false, 'timeline')).toBe(false)
  expect(canAddConnected(editor.read(), 'image', id)).toBe(false)
  editor.commands.undo()
  expect(editor.read().nodes).toEqual([picture])
  expect(editor.read().edges).toHaveLength(0)
  editor.commands.redo()
  expect(isTimelineNode(editor.read().nodes.find((n) => n.id === id))).toBe(true)
})

it('links project media once and creates missing library assets to the left without losing selection', () => {
  const editor = createCanvasEditor()
  editor.commands.insertNode(mediaNode('shot'))
  const id = editor.commands.add(
    'video',
    { x: 960, y: 10 },
    undefined,
    undefined,
    undefined,
    false,
    'timeline',
  )!
  const shot = { id: 'shot', label: '镜头' }
  expect(connectTimelineInput(editor, id, shot)).toBe(true)
  expect(connectTimelineInput(editor, id, shot)).toBe(true)
  expect(editor.read().edges).toHaveLength(1)
  const asset = mediaNode('extra', 'image').data.result!
  expect(connectTimelineInput(editor, id, { id: asset.id, label: '补充', asset })).toBe(true)
  const { nodes, edges, selectedId } = editor.read()
  expect(nodes[2].position.x).toBeLessThan(nodes[1].position.x)
  expect(edges).toMatchObject([
    { source: 'shot', target: id, order: 0 },
    { source: nodes[2].id, target: id, order: 1 },
  ])
  expect(selectedId).toBe(id)
  editor.commands.undo()
  expect(editor.read().nodes).toHaveLength(2)
  expect(editor.read().edges).toHaveLength(1)
  editor.commands.setWritable(false)
  expect(connectTimelineInput(editor, id, { id: asset.id, label: '补充', asset })).toBe(false)
})

it('uses one linked editor for a video shortcut and preserves existing inline drafts', () => {
  const editor = createCanvasEditor(builtinModels)
  editor.commands.insertNode(mediaNode('source'))
  const card = timelineWorkspaceTarget(editor, 'source')
  expect(card).not.toBe('source')
  expect(timelineWorkspaceTarget(editor, 'source')).toBe(card)
  expect(timelineWorkspaceTarget(editor, card)).toBe(card)
  expect(editor.read().nodes).toHaveLength(2)
  expect(editor.read().edges).toMatchObject([{ source: 'source', target: card }])
  expect(editor.read().nodes.find((n) => n.id === card)?.position.x).toBeGreaterThan(480)
  editor.commands.setAuthoring('source', {
    timeline: [{ assetId: 'source', start: 0, end: 3, mute: false }],
  })
  expect(timelineWorkspaceTarget(editor, 'source')).toBe('source')
})
