import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { createImageRuntime } from '@/pages/canvas/editor/image/runtime'
import type { CanvasDocument } from '@/pages/canvas/editor/document'
import type { SavedNode } from '@/types/canvas'
import type { ImageTask, ImageTaskInput } from '@opengencanvas/client/types/image-generation'
const input: ImageTaskInput = {
  requestId: 'request-a',
  nodeId: 'node',
  modelId: 'model',
  templateRevision: 'v1',
  prompt: 'input',
  parameters: {},
  inputAssetIds: [],
}
const saved = (version: number, taskId?: string): SavedNode => ({
  id: 'node',
  type: 'image',
  schemaVersion: 1,
  name: '图片',
  version,
  taskId,
  position: { x: 0, y: 0 },
  size: { width: 360, height: 240 },
  zIndex: 0,
  data: { text: '', prompt: 'input' },
})
function setup() {
  const document: CanvasDocument = {
    nodes: [
      {
        id: 'node',
        type: 'image',
        schemaVersion: 1,
        name: '图片',
        position: { x: 0, y: 0 },
        data: { prompt: 'input', text: '' },
      },
    ],
    edges: [],
  }
  return createImageRuntime({
    queryClient: new QueryClient(),
    scope: 'fixture',
    document: () => document,
    writable: () => true,
    applyResults: vi.fn<() => void>(),
    insertNode: vi.fn<(node: CanvasDocument['nodes'][number]) => void>(),
  })
}
it('retains an unknown generation request across remote document updates', () => {
  const runtime = setup(),
    submission = { input, pending: false, retryable: true, error: 'lost response' }
  runtime.setSubmission('node', submission)
  runtime.load([saved(1, 'task-a')], [saved(1, 'task-a')], true)
  runtime.load([saved(2, 'task-a')], [saved(2, 'task-a')], true)
  expect(runtime.read().submissions.node).toEqual(submission)
})
it('records a late accepted task without replacing a newer authoritative node binding', () => {
  const runtime = setup()
  runtime.load([saved(4, 'task-b')], [saved(4, 'task-b')], true)
  runtime.setSubmission('node', { input, pending: true })
  const task = {
    id: 'task-a',
    nodeId: 'node',
    requestId: input.requestId,
    kind: 'image',
    status: 'queued',
    updatedAt: '2026-11-04T00:00:00Z',
  } as ImageTask
  runtime.acceptTask('node', task, 1)
  expect(runtime.read().nodeTasks.node).toBe('task-b')
  expect(runtime.read().tasks['task-a']).toBe(task)
  expect(runtime.read().submissions.node).toBeUndefined()
})
it('honors a server clearing of a binding instead of restoring local task metadata', () => {
  const runtime = setup()
  runtime.load([saved(5, 'old-task')], [saved(5)], true)
  expect(runtime.read().nodeTasks.node).toBeUndefined()
})
