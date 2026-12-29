import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/pages/canvas/services/canvases'
import { APIError } from '@opengencanvas/client/services/api/auth'
import * as drafts from '@/services/canvas-drafts'
import type { CanvasBatch, CanvasBatchResult, SavedCanvas, SavedNode } from '@/types/canvas'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { CanvasSaveController, type SaveStatus } from '@/pages/canvas/editor/save-controller'
import { serializeCanvas } from '@/pages/canvas/editor/persistence'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { builtinModels } from '@tests/fixtures/models'

vi.mock('@/pages/canvas/services/canvases', () => ({
  loadCanvas: vi.fn<typeof api.loadCanvas>(),
  claimCanvas: vi.fn<typeof api.claimCanvas>(),
  releaseCanvas: vi.fn<typeof api.releaseCanvas>(),
  saveCanvas: vi.fn<typeof api.saveCanvas>(),
  savedBatch: vi.fn<typeof api.savedBatch>(),
  syncCanvas: vi.fn<typeof api.syncCanvas>(),
  lockCanvasNodes: vi.fn<typeof api.lockCanvasNodes>(),
}))
vi.mock('centrifuge', () => ({
  Centrifuge: class {
    on() {
      return this
    }
    connect() {}
    disconnect() {}
    setData() {}
  },
}))
vi.mock('@/services/canvas-drafts', () => ({
  readCanvasDraft: vi.fn<typeof drafts.readCanvasDraft>(),
  writeCanvasDraft: vi.fn<typeof drafts.writeCanvasDraft>(),
  removeCanvasDraft: vi.fn<typeof drafts.removeCanvasDraft>(),
}))
const canvasId = '00000000-0000-4000-8000-000000000001'
const original: SavedCanvas = {
  canvas: {
    scopeId: 'personal:user',
    canEdit: true,
    id: canvasId,
    name: '测试',
    revision: 0,
    createdAt: '',
    updatedAt: '',
  },
  viewport: { x: 0, y: 0, zoom: 1 },
  nodes: [],
  edges: [],
}
const controllers: CanvasSaveController[] = []
function ack(batch: CanvasBatch): CanvasBatchResult {
  return {
    canvas: {
      ...original.canvas,
      name: batch.name ?? original.canvas.name,
      revision: batch.baseRevision + 1,
    },
    viewport: batch.viewport ?? original.viewport,
    nodes: { created: batch.nodes.create, updated: [], deleted: batch.nodes.delete },
    edges: { created: batch.edges.create, updated: [], deleted: batch.edges.delete },
  }
}
function setup() {
  const store = createCanvasEditor(),
    statuses: SaveStatus[] = []
  const controller = new CanvasSaveController(store, 'user', canvasId, (status) =>
    statuses.push(status),
  )
  controllers.push(controller)
  return { store, controller, statuses }
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  const values = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  })
  vi.mocked(api.loadCanvas).mockResolvedValue(structuredClone(original))
  vi.mocked(api.claimCanvas).mockResolvedValue({ editable: true, generation: 1, expiresAt: '' })
  vi.mocked(api.releaseCanvas).mockResolvedValue()
  vi.mocked(drafts.writeCanvasDraft).mockResolvedValue()
  vi.mocked(drafts.removeCanvasDraft).mockResolvedValue()
})
afterEach(() => {
  controllers.splice(0).forEach((controller) => controller.stop())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('serialized canvas saving', () => {
  function teamFixture() {
    vi.stubGlobal('window', { location: { href: 'http://127.0.0.1:3046/' } })
    const node: SavedNode = {
      id: '00000000-0000-4000-8000-000000000011',
      type: 'text',
      schemaVersion: 1,
      name: '文本',
      version: 1,
      position: { x: 0, y: 0 },
      size: { width: 420, height: 260 },
      zIndex: 0,
      data: { text: 'base', prompt: '' },
    }
    let server: SavedCanvas = {
      ...structuredClone(original),
      canvas: { ...original.canvas, scopeId: 'team:fixture' },
      nodes: [node],
    }
    vi.mocked(api.loadCanvas).mockImplementation(async () => structuredClone(server))
    vi.mocked(api.claimCanvas).mockResolvedValue({
      editable: true,
      canEdit: true,
      generation: 1,
      collaboration: true,
      expiresAt: '2099-01-01T00:00:00Z',
    })
    vi.mocked(api.lockCanvasNodes).mockResolvedValue()
    vi.mocked(api.syncCanvas).mockImplementation(async (_id, access) => ({
      revision: server.canvas.revision,
      canEdit: true,
      events: [],
      snapshot: structuredClone(server),
      peers: [],
      locks: [
        {
          nodeId: node.id,
          sessionId: access.sessionId,
          userId: 'user',
          name: 'user',
          generation: 1,
          expiresAt: '2099-01-01T00:00:00Z',
        },
      ],
    }))
    return {
      node,
      get: () => server,
      set: (value: SavedCanvas) => {
        server = value
      },
    }
  }
  it('merges a team ACK and peer creation while retaining edits made during the save', async () => {
    const team = teamFixture(),
      { store, controller, statuses } = setup()
    await controller.start()
    await vi.waitFor(() => expect(store.session.getState().collaborationReady).toBe(true))
    store.commands.edit(team.node.id, 'submitted')
    let resolveFirst!: (value: CanvasBatchResult) => void
    vi.mocked(api.saveCanvas).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve
        }),
    )
    const flushing = controller.flush()
    await vi.waitFor(() => expect(api.saveCanvas).toHaveBeenCalledTimes(1))
    store.commands.edit(team.node.id, 'new input')
    const peer = {
      ...team.node,
      id: '00000000-0000-4000-8000-000000000012',
      data: { text: 'peer', prompt: '' },
    }
    const accepted = { ...team.node, version: 2, data: { text: 'submitted', prompt: '' } }
    team.set({
      ...team.get(),
      canvas: { ...team.get().canvas, revision: 2 },
      nodes: [accepted, peer],
    })
    vi.mocked(api.saveCanvas).mockImplementationOnce(async () => {
      const updated = { ...accepted, version: 3, data: { text: 'new input', prompt: '' } }
      team.set({
        ...team.get(),
        canvas: { ...team.get().canvas, revision: 3 },
        nodes: [updated, peer],
      })
      return {
        ...ack(vi.mocked(api.saveCanvas).mock.calls[1][1]),
        canvas: team.get().canvas,
        nodes: { created: [], updated: [updated], deleted: [] },
      }
    })
    resolveFirst({
      ...ack(vi.mocked(api.saveCanvas).mock.calls[0][1]),
      canvas: team.get().canvas,
      nodes: { created: [], updated: [accepted], deleted: [] },
    })
    await flushing
    expect(store.read().nodes.map((n) => n.data.text)).toEqual(['new input', 'peer'])
    expect(api.saveCanvas).toHaveBeenCalledTimes(2)
    expect(vi.mocked(api.saveCanvas).mock.calls[1][1]).toMatchObject({
      baseRevision: 2,
      nodes: { update: [{ id: team.node.id, changes: { data: { text: 'new input' } } }] },
    })
    expect(statuses.at(-1)?.mode).toBe('saved')
  })
  it('preserves an unknown team request after refresh without writing it under a new page identity', async () => {
    const team = teamFixture(),
      first = setup()
    await first.controller.start()
    await vi.waitFor(() => expect(first.store.session.getState().collaborationReady).toBe(true))
    first.store.commands.edit(team.node.id, 'unknown draft')
    vi.mocked(api.saveCanvas).mockRejectedValueOnce(new TypeError('lost response'))
    await expect(first.controller.flush()).rejects.toThrow('lost response')
    const journal = structuredClone(vi.mocked(drafts.writeCanvasDraft).mock.calls.at(-1)![0])
    first.controller.stop()
    vi.mocked(drafts.readCanvasDraft).mockResolvedValue(journal)
    vi.mocked(api.savedBatch).mockRejectedValue(new APIError(404, 'canvas_not_found'))
    const second = setup()
    await second.controller.start()
    expect(second.store.read().writable).toBe(false)
    expect(second.statuses.at(-1)).toMatchObject({ mode: 'conflict', hasRecovery: true })
    expect(api.saveCanvas).toHaveBeenCalledTimes(1)
    expect(journal.pending?.batch.requestId).toBe(
      vi.mocked(api.saveCanvas).mock.calls[0][1].requestId,
    )
  })
  it('queues edits made during an in-flight save without applying the old response to the editor', async () => {
    const { store, controller, statuses } = setup()
    let resolveFirst!: (result: CanvasBatchResult) => void
    vi.mocked(api.saveCanvas).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve
        }),
    )
    vi.mocked(api.saveCanvas).mockImplementation((_id, batch) => Promise.resolve(ack(batch)))
    await controller.start()
    store.commands.add('text', { x: 0, y: 0 })
    const id = store.read().nodes[0].id
    const flushing = controller.flush()
    await vi.waitFor(() => expect(api.saveCanvas).toHaveBeenCalledTimes(1))
    const first = vi.mocked(api.saveCanvas).mock.calls[0][1]
    store.commands.edit(id, '保存期间的新输入')
    const secondResponse = {
      ...first.nodes.create[0],
      data: { text: '保存期间的新输入', prompt: '' },
    }
    vi.mocked(api.saveCanvas).mockImplementation((_id, batch) =>
      Promise.resolve({
        ...ack(batch),
        nodes: { created: [], updated: [secondResponse], deleted: [] },
      }),
    )
    resolveFirst(ack(first))
    await flushing
    expect(api.saveCanvas).toHaveBeenCalledTimes(2)
    expect(vi.mocked(api.saveCanvas).mock.calls[1][1]).toMatchObject({
      baseRevision: 1,
      nodes: { create: [], update: [{ id, changes: { data: { text: '保存期间的新输入' } } }] },
    })
    expect(store.read().nodes[0].data.text).toBe('保存期间的新输入')
    expect(statuses.at(-1)?.mode).toBe('saved')
  })
  it('reconnects the same team page by replaying the exact unknown request', async () => {
    const team = teamFixture(),
      { store, controller } = setup()
    await controller.start()
    await vi.waitFor(() => expect(store.session.getState().collaborationReady).toBe(true))
    store.commands.edit(team.node.id, 'offline input')
    vi.mocked(api.saveCanvas).mockRejectedValueOnce(new TypeError('offline'))
    await expect(controller.flush()).rejects.toThrow('offline')
    const original = structuredClone(vi.mocked(api.saveCanvas).mock.calls[0][1])
    vi.mocked(api.claimCanvas).mockRejectedValueOnce(new TypeError('offline'))
    await controller.renew()
    expect(store.read().writable).toBe(false)
    vi.mocked(api.savedBatch).mockRejectedValueOnce(new APIError(404, 'canvas_not_found'))
    await controller.renew()
    expect(store.read().writable).toBe(true)
    vi.mocked(api.saveCanvas).mockImplementationOnce(async (_id, batch) => {
      const updated = { ...team.node, version: 2, data: { text: 'offline input', prompt: '' } }
      team.set({ ...team.get(), canvas: { ...team.get().canvas, revision: 1 }, nodes: [updated] })
      return {
        ...ack(batch),
        canvas: team.get().canvas,
        nodes: { created: [], updated: [updated], deleted: [] },
      }
    })
    await controller.flush()
    expect(vi.mocked(api.saveCanvas).mock.calls[1][1]).toEqual(original)
    expect(store.read().nodes[0].data.text).toBe('offline input')
  })
  it('retries an unconfirmed response with exactly the same request ID and body', async () => {
    const { store, controller } = setup()
    await controller.start()
    store.commands.add('text', { x: 0, y: 0 })
    vi.mocked(api.saveCanvas).mockRejectedValueOnce(new TypeError('network disconnected'))
    await expect(controller.flush()).rejects.toThrow('network disconnected')
    const first = structuredClone(vi.mocked(api.saveCanvas).mock.calls[0][1])
    store.commands.add('image', { x: 500, y: 0 })
    vi.mocked(api.saveCanvas).mockImplementation((_id, batch) => Promise.resolve(ack(batch)))
    await controller.flush()
    expect(vi.mocked(api.saveCanvas).mock.calls[1][1]).toEqual(first)
    expect(vi.mocked(api.saveCanvas).mock.calls[2][1].baseRevision).toBe(1)
    expect(controller.dirty).toBe(false)
  })
  it('still flushes an unconfirmed write when the user undoes back to the last saved document', async () => {
    const { store, controller } = setup()
    await controller.start()
    store.commands.add('text', { x: 0, y: 0 })
    vi.mocked(api.saveCanvas).mockRejectedValueOnce(new TypeError('lost acknowledgement'))
    await expect(controller.flush()).rejects.toThrow('lost acknowledgement')
    store.commands.undo()
    expect(store.read().nodes).toHaveLength(0)
    expect(controller.dirty).toBe(true)
    vi.mocked(api.saveCanvas).mockImplementation((_id, batch) => Promise.resolve(ack(batch)))
    await controller.flush()
    expect(api.saveCanvas).toHaveBeenCalledTimes(3)
    expect(vi.mocked(api.saveCanvas).mock.calls[2][1].nodes.delete).toHaveLength(1)
    expect(controller.dirty).toBe(false)
  })
  it('resolves a lost acknowledgement before restoring later edits from the local journal', async () => {
    const sourceStore = createCanvasEditor()
    sourceStore.commands.add('text', { x: 0, y: 0 })
    const snapshot = serializeCanvas(sourceStore.read())
    const node = snapshot.nodes[0],
      batch: CanvasBatch = {
        sessionId: crypto.randomUUID(),
        generation: 1,
        requestId: crypto.randomUUID(),
        baseRevision: 0,
        nodes: { create: [node], update: [], delete: [] },
        edges: { create: [], update: [], delete: [] },
      }
    const response = ack(batch)
    const local = structuredClone(snapshot)
    local.name = '离线修改的名称'
    vi.mocked(drafts.readCanvasDraft).mockResolvedValue({
      version: 1,
      key: 'prior',
      userId: 'user',
      canvasId,
      revision: 0,
      base: { ...snapshot, nodes: [] },
      local,
      pending: { batch, snapshot },
    })
    sessionStorage.setItem(`opengencanvas:canvas:user:${canvasId}`, 'prior')
    vi.mocked(api.savedBatch).mockResolvedValue(response)
    vi.mocked(api.loadCanvas).mockResolvedValue({
      ...original,
      canvas: response.canvas,
      nodes: [node],
    })
    vi.mocked(api.saveCanvas).mockImplementation((_id, batch) => Promise.resolve(ack(batch)))
    const { store, controller } = setup()
    await controller.start()
    expect(store.read().nodes).toHaveLength(1)
    expect(store.read().name).toBe('离线修改的名称')
    await controller.flush()
    expect(vi.mocked(api.saveCanvas).mock.calls[0][1]).toMatchObject({
      baseRevision: 1,
      name: '离线修改的名称',
      nodes: { create: [] },
    })
  })
  it('merges independent saves from personal tabs without moving either viewport', async () => {
    let server = structuredClone(original)
    vi.mocked(api.claimCanvas).mockImplementation(async () => ({
      generation: 1,
      editable: true,
      canEdit: true,
      expiresAt: '',
      revision: server.canvas.revision,
    }))
    vi.mocked(api.loadCanvas).mockImplementation(async () => structuredClone(server))
    vi.mocked(api.saveCanvas).mockImplementation(async (_, batch) => {
      if (batch.baseRevision !== server.canvas.revision)
        throw new APIError(409, 'canvas_revision_changed')
      const result = ack(batch)
      result.viewport = batch.viewport ?? server.viewport
      server = {
        ...server,
        canvas: result.canvas,
        viewport: result.viewport,
        nodes: [...server.nodes, ...batch.nodes.create],
      }
      return result
    })
    const first = setup(),
      second = setup()
    await Promise.all([first.controller.start(), second.controller.start()])
    first.store.commands.add('text', { x: 20, y: 20 })
    first.store.commands.setViewport({ x: 100, y: 150, zoom: 2 })
    second.store.commands.add('text', { x: 400, y: 20 })
    await first.controller.flush()
    await second.controller.flush()
    const [one, stale, retried] = vi.mocked(api.saveCanvas).mock.calls.map(([, batch]) => batch)
    expect(one.sessionId).not.toBe(stale.sessionId)
    expect(retried.requestId).not.toBe(stale.requestId)
    expect(retried.baseRevision).toBe(1)
    expect(retried.nodes.create).toEqual(stale.nodes.create)
    expect(retried.viewport).toBeUndefined()
    expect(server.nodes).toHaveLength(2)
    await first.controller.renew()
    for (const tab of [first, second]) {
      expect(tab.store.read().writable).toBe(true)
      expect(tab.store.read().nodes).toHaveLength(2)
      expect(tab.controller.dirty).toBe(false)
      expect(tab.statuses.at(-1)?.mode).toBe('saved')
    }
    expect(first.store.read().viewport).toEqual(server.viewport)
    expect(second.store.read().viewport).toEqual(original.viewport)
    await vi.advanceTimersByTimeAsync(3000)
    expect(api.saveCanvas).toHaveBeenCalledTimes(3)
    expect(api.lockCanvasNodes).not.toHaveBeenCalled()
    expect(api.syncCanvas).not.toHaveBeenCalled()
  })
  it('does not replace a newer edit to the same field when rebasing a personal tab', async () => {
    const { store, controller, statuses } = setup()
    await controller.start()
    store.commands.setName('本地标题')
    vi.mocked(api.loadCanvas).mockResolvedValue({
      ...original,
      canvas: { ...original.canvas, revision: 1, name: '其他标签的标题' },
    })
    vi.mocked(api.saveCanvas).mockRejectedValue(new APIError(409, 'canvas_revision_changed'))
    await expect(controller.flush()).rejects.toMatchObject({ status: 409 })
    expect(statuses.at(-1)).toMatchObject({ mode: 'conflict', hasRecovery: true })
    expect(store.read().name).toBe('本地标题')
    expect(api.saveCanvas).toHaveBeenCalledTimes(1)
    expect(vi.mocked(drafts.writeCanvasDraft).mock.calls.at(-1)?.[0].local.name).toBe('本地标题')
    await controller.useServer()
    expect(store.read().name).toBe('其他标签的标题')
    expect(store.read().writable).toBe(true)
  })
  it('keeps edits made while fetching a notification and never echoes the other viewport', async () => {
    const { store, controller } = setup()
    await controller.start()
    vi.mocked(api.claimCanvas).mockResolvedValue({
      generation: 1,
      editable: true,
      expiresAt: '',
      revision: 1,
    })
    const doc = {
      ...original,
      canvas: { ...original.canvas, revision: 1, name: '其他标签' },
      viewport: { x: 10, y: 20, zoom: 2 },
    }
    vi.mocked(api.loadCanvas).mockResolvedValue(doc)
    await controller.renew()
    expect(store.read().name).toBe('其他标签')
    expect(store.read().viewport).toEqual(original.viewport)
    expect(controller.dirty).toBe(false)
    vi.mocked(api.claimCanvas).mockResolvedValue({
      generation: 1,
      editable: true,
      expiresAt: '',
      revision: 2,
    })
    vi.mocked(api.loadCanvas).mockImplementationOnce(async () => {
      store.commands.setName('本地正在输入')
      return { ...doc, canvas: { ...doc.canvas, revision: 2, name: '其他标签再次修改' } }
    })
    await controller.renew()
    expect(store.read().name).toBe('本地正在输入')
    expect(controller.dirty).toBe(true)
    expect(api.saveCanvas).not.toHaveBeenCalled()
  })
  it('preserves a conflicting draft and stops writes instead of overwriting the server', async () => {
    const { store, controller, statuses } = setup()
    await controller.start()
    store.commands.add('text', { x: 0, y: 0 })
    vi.mocked(api.saveCanvas).mockRejectedValue(new APIError(409, 'canvas_revision_changed'))
    await expect(controller.flush()).rejects.toBeInstanceOf(APIError)
    expect(store.read().writable).toBe(false)
    expect(store.read().nodes).toHaveLength(1)
    expect(statuses.at(-1)).toMatchObject({ mode: 'conflict', hasRecovery: true, localSaved: true })
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.saveCanvas).toHaveBeenCalledTimes(1)
  })
  it('lets a rejected document be corrected without replaying its invalid batch', async () => {
    const { store, controller } = setup()
    await controller.start()
    store.commands.add('text', { x: 0, y: 0 })
    vi.mocked(api.saveCanvas).mockRejectedValueOnce(new APIError(400, 'invalid_canvas_document'))
    await expect(controller.flush()).rejects.toBeInstanceOf(APIError)
    const rejected = vi.mocked(api.saveCanvas).mock.calls[0][1]
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.saveCanvas).toHaveBeenCalledTimes(1)
    store.commands.edit(store.read().nodes[0].id, '已修正')
    vi.mocked(api.saveCanvas).mockImplementation((_id, batch) => Promise.resolve(ack(batch)))
    await controller.flush()
    const corrected = vi.mocked(api.saveCanvas).mock.calls[1][1]
    expect(corrected.requestId).not.toBe(rejected.requestId)
    expect(corrected.baseRevision).toBe(0)
    expect(corrected.nodes.create[0].data.text).toBe('已修正')
  })
})

function agentBatch(): CanvasBatch {
  return {
    sessionId: '',
    generation: 0,
    requestId: crypto.randomUUID(),
    baseRevision: 0,
    nodes: {
      create: [
        {
          id: crypto.randomUUID(),
          type: 'text',
          schemaVersion: 1,
          name: 'Agent 新节点',
          position: { x: 0, y: 0 },
          size: { width: 480, height: 270 },
          zIndex: 0,
          data: { text: '正文', prompt: '' },
        },
      ],
      update: [],
      delete: [],
    },
    edges: { create: [], update: [], delete: [] },
  }
}
describe('durable Agent canvas operations', () => {
  it('submits a stale position-only proposal unchanged for authoritative receipt checking', async () => {
    const batch = agentBatch()
    const node = batch.nodes.create[0]
    vi.mocked(api.loadCanvas).mockResolvedValue({
      ...structuredClone(original),
      canvas: { ...original.canvas, revision: 2 },
      viewport: { x: 300, y: 200, zoom: 0.5 },
      nodes: [node],
    })
    batch.nodes = {
      create: [],
      update: [{ id: node.id, changes: { position: { x: 800, y: 900 } } }],
      delete: [],
    }
    vi.mocked(api.savedBatch).mockRejectedValue(new APIError(404, 'canvas_not_found'))
    vi.mocked(api.saveCanvas).mockImplementation(async (_id, submitted) => ({
      ...ack(submitted),
      canvas: { ...original.canvas, revision: 3 },
      viewport: { x: 300, y: 200, zoom: 0.5 },
      nodes: { created: [], updated: [{ ...node, position: { x: 800, y: 900 } }], deleted: [] },
    }))
    const { store, controller } = setup()
    await controller.start()
    await controller.applyAgentBatch(batch)
    expect(api.saveCanvas).toHaveBeenCalledTimes(1)
    const submitted = vi.mocked(api.saveCanvas).mock.calls[0][1]
    expect(submitted.requestId).toBe(batch.requestId)
    expect(submitted.baseRevision).toBe(0)
    expect(submitted.nodes.update).toEqual(batch.nodes.update)
    expect(submitted.viewport).toBeUndefined()
    expect(store.read().nodes[0].position).toEqual({ x: 800, y: 900 })
    expect(store.read().viewport).toEqual({ x: 300, y: 200, zoom: 0.5 })
    expect(controller.dirty).toBe(false)
  })
  it('retains uploaded reference assets through save, lost response and refresh without saving metadata', async () => {
    const { store, controller } = setup()
    const batch = agentBatch()
    const asset = {
      id: crypto.randomUUID(),
      url: '/api/v1/image-assets/uploaded',
      contentType: 'image/png' as const,
      width: 480,
      height: 270,
      byteSize: 100,
      createdAt: '2026-10-28T00:00:00Z',
    }
    const reference = {
      ...batch.nodes.create[0],
      type: 'image' as const,
      data: { text: '', prompt: '', assetId: asset.id },
      result: asset,
    }
    batch.nodes.create[0] = reference
    const output = {
      ...reference,
      id: crypto.randomUUID(),
      result: undefined,
      data: {
        text: '',
        prompt: '商品图片',
        generation: {
          modelId: builtinModels[0].id,
          templateRevision: builtinModels[0].revision,
          parameters: { ratio: '16:9', resolution: '2K' },
          drafts: {},
        },
      },
    }
    batch.nodes.create.push(output)
    batch.edges.create.push({
      id: crypto.randomUUID(),
      source: reference.id,
      target: output.id,
      sourcePort: 'image',
      targetPort: 'reference-image',
      order: 0,
    })
    vi.mocked(api.savedBatch).mockRejectedValue(new APIError(404, 'canvas_not_found'))
    vi.mocked(api.saveCanvas).mockRejectedValueOnce(new TypeError('lost response'))
    await controller.start()
    await expect(controller.applyAgentBatch(batch)).rejects.toThrow('lost response')
    const first = vi.mocked(api.saveCanvas).mock.calls[0][1]
    expect(first.nodes.create[0].data.assetId).toBe(asset.id)
    expect(first.nodes.create[0].result).toBeUndefined()
    expect(batch.nodes.create[0].result).toEqual(asset)
    expect(store.read().nodes[0].data.result).toEqual(asset)
    store.commands.edit(output.id, '较新的提示词')
    vi.mocked(api.saveCanvas).mockImplementation((_id, b) =>
      Promise.resolve({
        ...ack(b),
        nodes: b.nodes.create.length
          ? { created: [{ ...reference }, output], updated: [], deleted: [] }
          : {
              created: [],
              updated: [{ ...output, data: { ...output.data, prompt: '较新的提示词' } }],
              deleted: [],
            },
      }),
    )
    await controller.flush()
    expect(vi.mocked(api.saveCanvas).mock.calls[1][1]).toEqual(first)
    expect(api.saveCanvas).toHaveBeenCalledTimes(3)
    const correction = vi.mocked(api.saveCanvas).mock.calls[2][1]
    expect(correction.nodes.update).toHaveLength(1)
    expect(correction.nodes.update[0].id).toBe(output.id)
    expect(controller.dirty).toBe(false)
    expect(imageInput(store.read(), builtinModels, output.id).inputAssetIds).toEqual([asset.id])
    const restored = createCanvasEditor(builtinModels)
    restored.commands.load(store.snapshot())
    expect(imageInput(restored.read(), builtinModels, output.id).inputAssetIds).toEqual([asset.id])
    expect(restored.read().nodes[0].data.result).toEqual(asset)
  })
  it('quarantines a rejected Agent batch across autosave and refresh without changing its receipt ID', async () => {
    const { store, controller, statuses } = setup()
    const batch = agentBatch()
    vi.mocked(api.savedBatch).mockRejectedValue(new APIError(404, 'canvas_not_found'))
    vi.mocked(api.saveCanvas).mockRejectedValueOnce(new APIError(400, 'invalid_canvas_document'))
    await controller.start()
    await expect(controller.applyAgentBatch(batch)).rejects.toMatchObject({ status: 400 })
    expect(store.read().writable).toBe(false)
    expect(statuses.at(-1)?.mode).toBe('conflict')
    const journal = vi.mocked(drafts.writeCanvasDraft).mock.calls.at(-1)![0]
    expect(journal.pending?.batch.requestId).toBe(batch.requestId)
    expect(journal.pending?.origin).toBe('agent')
    expect(journal.pending?.rejected).toBe(true)
    await vi.advanceTimersByTimeAsync(10000)
    await expect(controller.flush()).rejects.toThrow('画布内容或大小不符合保存要求')
    expect(api.saveCanvas).toHaveBeenCalledTimes(1)
    controller.stop()
    vi.mocked(drafts.readCanvasDraft).mockResolvedValue(journal)
    const restored = setup()
    await restored.controller.start()
    expect(restored.store.read().nodes).toHaveLength(0)
    expect(restored.store.read().writable).toBe(false)
    expect(restored.statuses.at(-1)?.hasRecovery).toBe(true)
    await expect(restored.controller.flush()).rejects.toThrow('Agent 修改保存失败')
    expect(api.saveCanvas).toHaveBeenCalledTimes(1)
  })
  it('rejects unresolved uploaded references before changing or saving the canvas', async () => {
    const { store, controller } = setup()
    const batch = agentBatch()
    batch.nodes.create[0].type = 'image'
    batch.nodes.create[0].data = { text: '', prompt: '', assetId: crypto.randomUUID() }
    vi.mocked(api.savedBatch).mockRejectedValue(new APIError(404, 'canvas_not_found'))
    await controller.start()
    await expect(controller.applyAgentBatch(batch)).rejects.toThrow('引用素材信息未加载')
    expect(store.read().nodes).toHaveLength(0)
    expect(api.saveCanvas).not.toHaveBeenCalled()
  })
  it('saves with the operation ID, retains in-flight user edits and replays the receipt without reapplying', async () => {
    const { store, controller } = setup()
    const batch = agentBatch()
    vi.mocked(api.savedBatch).mockRejectedValueOnce(new APIError(404, 'canvas_not_found'))
    let finish!: (value: CanvasBatchResult) => void
    vi.mocked(api.saveCanvas).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    await controller.start()
    const applying = controller.applyAgentBatch(batch)
    await vi.waitFor(() => expect(api.saveCanvas).toHaveBeenCalledTimes(1))
    const first = vi.mocked(api.saveCanvas).mock.calls[0][1]
    expect(first.requestId).toBe(batch.requestId)
    store.commands.edit(batch.nodes.create[0].id, '用户的新输入')
    vi.mocked(api.saveCanvas).mockImplementation((_id, b) =>
      Promise.resolve({
        ...ack(b),
        nodes: {
          created: [],
          deleted: [],
          updated: [{ ...batch.nodes.create[0], data: { text: '用户的新输入', prompt: '' } }],
        },
      }),
    )
    finish(ack(first))
    await applying
    expect(store.read().nodes[0].data.text).toBe('用户的新输入')
    expect(api.saveCanvas).toHaveBeenCalledTimes(2)
    vi.mocked(api.savedBatch).mockResolvedValue(ack(first))
    await controller.applyAgentBatch(batch)
    expect(api.saveCanvas).toHaveBeenCalledTimes(2)
    expect(store.read().nodes[0].data.text).toBe('用户的新输入')
  })
  it('flushes local changes then rejects a stale Agent revision without adding its node', async () => {
    const { store, controller } = setup()
    vi.mocked(api.savedBatch).mockRejectedValue(new APIError(404, 'canvas_not_found'))
    vi.mocked(api.saveCanvas).mockImplementation((_id, b) => Promise.resolve(ack(b)))
    await controller.start()
    store.commands.add('text', { x: 1, y: 2 })
    await expect(controller.applyAgentBatch(agentBatch())).rejects.toMatchObject({ status: 409 })
    expect(store.read().nodes).toHaveLength(1)
    expect(store.read().nodes[0].name).not.toBe('Agent 新节点')
  })
})

describe('resource scope and permission revocation', () => {
  it.each([403, 404])(
    'pauses writes and keeps the exact draft after permission failure %i',
    async (status) => {
      const { store, controller, statuses } = setup()
      await controller.start()
      store.commands.add('text', { x: 0, y: 0 })
      const originalText = store.read().nodes[0].id
      vi.mocked(api.saveCanvas).mockRejectedValue(
        new APIError(status, status === 403 ? 'scope_forbidden' : 'canvas_not_found'),
      )
      await expect(controller.flush()).rejects.toBeInstanceOf(APIError)
      const rejected = vi.mocked(api.saveCanvas).mock.calls[0][1]
      expect(store.read().writable).toBe(false)
      expect(store.session.getState().canEdit).toBe(false)
      expect(store.read().nodes[0].id).toBe(originalText)
      expect(controller.dirty).toBe(true)
      expect(statuses.at(-1)).toMatchObject({ mode: 'readonly', hasRecovery: true })
      expect(vi.mocked(drafts.writeCanvasDraft).mock.calls.at(-1)?.[0].pending?.batch).toEqual(
        rejected,
      )
      await vi.advanceTimersByTimeAsync(1000)
      expect(api.saveCanvas).toHaveBeenCalledTimes(1)
    },
  )
  it('takes scope from the server document and never grants a viewer editing rights', async () => {
    const teamScope = `team:${canvasId}`
    vi.mocked(api.loadCanvas).mockResolvedValue({
      ...structuredClone(original),
      canvas: { ...original.canvas, scopeId: teamScope, canEdit: false },
    })
    vi.mocked(api.claimCanvas).mockResolvedValue({
      editable: false,
      canEdit: false,
      generation: 0,
      expiresAt: '',
    })
    const { store, controller, statuses } = setup()
    await controller.start()
    expect(store.session.getState()).toMatchObject({
      scopeId: teamScope,
      canEdit: false,
      writable: false,
    })
    store.commands.add('text', { x: 0, y: 0 })
    expect(store.read().nodes).toHaveLength(0)
    expect(statuses.at(-1)?.message).toBe('当前空间为只读')
    await expect(controller.beforeOperation()).rejects.toThrow('当前空间为只读')
    expect(api.saveCanvas).not.toHaveBeenCalled()
  })
  it('includes the persisted scope in generation and upload operation contexts', async () => {
    const teamScope = `team:${canvasId}`
    vi.mocked(api.loadCanvas).mockResolvedValue({
      ...structuredClone(original),
      canvas: { ...original.canvas, scopeId: teamScope },
    })
    const { controller } = setup()
    await controller.start()
    await expect(controller.beforeOperation()).resolves.toMatchObject({
      scopeId: teamScope,
      canvasId,
    })
  })
})
