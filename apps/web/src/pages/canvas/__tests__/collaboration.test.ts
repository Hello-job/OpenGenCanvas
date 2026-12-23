import { expect, it } from 'vitest'
import { mergeCollaboration } from '@/pages/canvas/editor/collaboration'
import { acknowledgeCanvas } from '@/pages/canvas/editor/persistence'
import type { CanvasSnapshot, SavedNode } from '@/types/canvas'
const node = (id: string, text: string, version = 1): SavedNode => ({
  id,
  type: 'text',
  schemaVersion: 1,
  name: '文本',
  version,
  position: { x: 0, y: 0 },
  size: { width: 420, height: 260 },
  zIndex: 0,
  data: { text, prompt: '' },
})
const snapshot = (...nodes: SavedNode[]): CanvasSnapshot => ({
  name: '画布',
  viewport: { x: 0, y: 0, zoom: 1 },
  nodes,
  edges: [],
})
it('merges another node without overwriting new local input or moving the viewport', () => {
  const base = snapshot(node('a', 'old'), node('b', 'old'))
  const local = snapshot(node('a', 'typing'), node('b', 'old'))
  local.viewport = { x: 20, y: 30, zoom: 2 }
  const remote = snapshot(node('a', 'old'), node('b', 'remote', 2))
  const merged = mergeCollaboration(base, local, remote)
  expect(merged.nodes.map((n) => n.data.text)).toEqual(['typing', 'remote'])
  expect(merged.viewport).toEqual(local.viewport)
})
it('treats a known ACK as the base for edits typed while its response was in flight', () => {
  const base = snapshot(node('a', 'before'), node('b', 'before'))
  const pending = snapshot(node('a', 'new input'), node('b', 'before'))
  const server = snapshot(node('a', 'submitted', 2), node('b', 'other editor', 2))
  const acknowledged = acknowledgeCanvas(base, {
    canvas: {
      scopeId: 'team:1',
      canEdit: true,
      id: 'canvas',
      name: '画布',
      revision: 3,
      createdAt: '',
      updatedAt: '',
    },
    viewport: base.viewport,
    nodes: { created: [], updated: [node('a', 'submitted', 2)], deleted: [] },
    edges: { created: [], updated: [], deleted: [] },
  })
  const merged = mergeCollaboration(acknowledged, pending, server)
  expect(merged.nodes.map((n) => n.data.text)).toEqual(['new input', 'other editor'])
})
it('pauses on a changed or deleted edited node and never resurrects it', () => {
  const base = snapshot(node('a', 'before')),
    local = snapshot(node('a', 'draft'))
  expect(() => mergeCollaboration(base, local, snapshot(node('a', 'other', 2)))).toThrow(/本地草稿/)
  expect(() => mergeCollaboration(base, local, snapshot())).toThrow(/已删除/)
})
it('merges task identity and node version without overwriting draft input', () => {
  const base = snapshot(node('a', 'before')),
    local = snapshot(node('a', 'draft'))
  const remote = snapshot({ ...node('a', 'before', 2), taskId: 'task-id' })
  const merged = mergeCollaboration(base, local, remote)
  expect(merged.nodes[0]).toMatchObject({ taskId: 'task-id', version: 2, data: { text: 'draft' } })
})
it('rejects conflicting new identities and stale edge changes', () => {
  expect(() =>
    mergeCollaboration(snapshot(), snapshot(node('a', 'local')), snapshot(node('a', 'remote'))),
  ).toThrow(/身份/)
  const base = snapshot(node('a', 'a'), node('b', 'b'), node('c', 'c'))
  base.edges = [
    {
      id: 'edge',
      source: 'a',
      target: 'b',
      sourcePort: 'text',
      targetPort: 'prompt',
      order: 0,
      version: 1,
    },
  ]
  const local = structuredClone(base),
    remote = structuredClone(base)
  local.edges[0].order = 1
  remote.edges[0].target = 'c'
  expect(() => mergeCollaboration(base, local, remote)).toThrow(/连线/)
})
