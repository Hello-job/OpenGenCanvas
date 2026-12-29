// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { afterEach, expect, it, vi } from 'vitest'
import { useDirectorGeneration } from '@/pages/canvas/director/hooks/use-director-generation'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import {
  getDirectorConversation,
  getDirectorModelCatalog,
  getAgentRequest,
  getAgentDirectorPreview,
  submitAgentRun,
  stopAgentRun,
} from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { AgentCatalog, AgentRunDetail } from '@opengencanvas/client/types/agent'

vi.mock('@/pages/agent/services/agent', () => ({
  getDirectorConversation: vi.fn<typeof getDirectorConversation>(),
  getDirectorModelCatalog: vi.fn<typeof getDirectorModelCatalog>(),
  getAgentRequest: vi.fn<typeof getAgentRequest>(),
  getAgentDirectorPreview: vi.fn<typeof getAgentDirectorPreview>(),
  submitAgentRun: vi.fn<typeof submitAgentRun>(),
  stopAgentRun: vi.fn<typeof stopAgentRun>(),
}))
afterEach(() => vi.resetAllMocks())

it('blocks a new model turn until output completion or explicit durable cancellation', async () => {
  const f = await fixture({ request: 'applied', modern: true })
  try {
    const original = f.document()
    await act(async () =>
      f.editor.commands.setDirector(f.id, {
        ...original,
        generation: {
          ...original.generation!,
          outputs: [
            {
              id: crypto.randomUUID(),
              kind: 'image',
              cameraId: 'camera-1',
              status: 'pending',
              documentUpdatedAt: original.updatedAt,
            },
          ],
        },
      }),
    )
    expect(f.get().canSend).toBe(false)
    const objects = f.document().project.objects
    await act(async () => f.get().dismissOutputs())
    expect(f.document().generation?.outputs?.[0].status).toBe('dismissed')
    expect(f.document().project.objects).toEqual(objects)
    expect(f.persistence.flush).toHaveBeenCalledOnce()
    expect(f.get().canSend).toBe(true)
    expect(submitAgentRun).not.toHaveBeenCalled()
    await act(async () => f.get().retryOutputs())
    expect(f.document().generation?.outputs?.[0].status).toBe('dismissed')
  } finally {
    await f.close()
  }
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

function addPanorama(editor: ReturnType<typeof createCanvasEditor>, id: string) {
  editor.commands.add('image', { x: 500, y: 0 })
  const image = editor.read().nodes.at(-1)!
  editor.document.setState((state) => ({
    nodes: state.nodes.map((node) =>
      node.id === image.id
        ? {
            ...node,
            data: {
              ...node.data,
              result: {
                id: crypto.randomUUID(),
                url: '/reference.png',
                contentType: 'image/png',
                byteSize: 128,
                createdAt: new Date().toISOString(),
                width: 100,
                height: 100,
              },
            },
          }
        : node,
    ),
  }))
  editor.commands.connect(image.id, id)
}

async function fixture(
  options: {
    request?: 'pending' | 'applied'
    modern?: boolean
    catalog?: AgentCatalog
    panorama?: boolean
    initialSave?: Promise<void>
  } = {},
) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const editor = createCanvasEditor()
  editor.commands.add('director', { x: 0, y: 0 })
  const initial = editor.read().nodes[0]
  const id = initial.id
  editor.commands.edit(id, '雨夜街角，两人相向而立')
  const model = {
    id: crypto.randomUUID(),
    revision: 'v1',
    name: 'Text fixture',
    supportsImages: false,
  }
  if (options.request) {
    const doc = editor.read().nodes[0].data.director!
    editor.commands.setDirector(id, {
      ...doc,
      generation: {
        ...(options.modern ? { conversationId: crypto.randomUUID() } : {}),
        requestId: crypto.randomUUID(),
        modelId: model.id,
        modelRevision: model.revision,
        documentUpdatedAt: doc.updatedAt,
        prompt: editor.read().nodes[0].data.prompt,
        status: options.request,
      },
    })
  }
  if (options.panorama) addPanorama(editor, id)
  vi.mocked(getDirectorModelCatalog).mockResolvedValue(
    options.catalog ?? { available: true, models: [model] },
  )
  vi.mocked(getAgentRequest).mockRejectedValue(new APIError(404, 'agent_not_found'))
  vi.mocked(getDirectorConversation).mockResolvedValue({ sessionId: '', sessions: [], turns: [] })
  const events: string[] = []
  const context = {
    canvasId: crypto.randomUUID(),
    canvasRevision: 3,
    sessionId: crypto.randomUUID(),
    leaseGeneration: 1,
  }
  const persistence = {
    canvasId: context.canvasId,
    dirty: !!options.initialSave,
    beforeOperation: vi
      .fn<CanvasSaveController['beforeOperation']>()
      .mockImplementation(async () => {
        expect(
          editor.read().nodes.find((node) => node.id === id)!.data.director!.generation?.status,
        ).toBe('pending')
        events.push('saved')
        return { ...context, scopeId: 'personal:director-owner' }
      }),
    flush: vi.fn<CanvasSaveController['flush']>().mockImplementation(async () => {
      events.push('flush')
      await options.initialSave
    }),
    rejectExternalWrite: vi.fn<CanvasSaveController['rejectExternalWrite']>(),
  } as unknown as CanvasSaveController
  const accepted = vi.fn<() => void>()
  let hook!: ReturnType<typeof useDirectorGeneration>
  const root = createRoot(document.createElement('div'))
  function Probe() {
    // Keep the mounted caller alive when testing a late response after deletion.
    const node = useStore(
      editor.document,
      (state) => state.nodes.find((item) => item.id === id) ?? initial,
    )
    const value = useDirectorGeneration(editor, node, persistence, true, accepted)
    useEffect(() => {
      hook = value
    })
    return (
      <span>
        {value.catalog.status}:{value.detail.status}
      </span>
    )
  }
  await act(async () => {
    root.render(
      <QueryClientProvider client={editor.queryClient}>
        <Probe />
      </QueryClientProvider>,
    )
    await settle()
  })
  await act(settle)
  const getDocument = () => editor.read().nodes.find((node) => node.id === id)!.data.director!
  const detail = (status: AgentRunDetail['run']['status']) =>
    ({
      run: { id: crypto.randomUUID(), requestId: getDocument().generation!.requestId, status },
      messages: [],
      steps:
        options.modern && status === 'succeeded'
          ? [{ id: 1, kind: 'tool', name: 'director_prepare_scene', outcome: 'success' }]
          : [],
    }) as unknown as AgentRunDetail
  return {
    editor,
    id,
    model,
    context,
    events,
    accepted,
    persistence,
    document: getDocument,
    detail,
    get: () => hook,
    result: () => {
      const doc = getDocument()
      return {
        requestId: doc.generation!.requestId,
        director: {
          ...doc,
          generation: { ...doc.generation!, status: 'applied' as const },
          project: { ...doc.project, scene: { ...doc.project.scene, backgroundColor: '#222233' } },
        },
      }
    },
    succeed: async () => {
      vi.mocked(getAgentRequest).mockResolvedValue(detail('succeeded'))
      await act(async () => {
        await hook.detail.refetch()
        await settle()
      })
      await act(settle)
    },
    close: async () => {
      await act(async () => root.unmount())
      editor.queryClient.clear()
    },
  }
}

it('opens a fresh conversation draft without dispatch and keeps old turns out of the new history', async () => {
  const f = await fixture({ request: 'applied', modern: true })
  try {
    const previous = f.document().generation!.conversationId!
    vi.mocked(getDirectorConversation).mockResolvedValue({
      sessionId: previous,
      sessions: [{ id: previous, title: '旧分镜' }],
      turns: [{ ...f.detail('succeeded'), legacy: false, resultReady: true }],
    })
    await act(async () => {
      await f.get().refresh()
      await settle()
    })
    expect(f.get().turns).toHaveLength(1)
    await act(async () => f.get().selectConversation('new'))
    expect(f.get().turns).toHaveLength(0)
    expect(f.get().viewingRequest).toBe(false)
    expect(submitAgentRun).not.toHaveBeenCalled()
    const prompt = f.get().node.data.prompt
    vi.mocked(submitAgentRun).mockRejectedValue(new Error('lost response'))
    await act(async () => f.get().submit())
    expect(f.document().generation!.conversationId).not.toBe(previous)
    expect(f.document().generation!.prompt).toBe(prompt)
    expect(submitAgentRun).toHaveBeenCalledOnce()
    expect(vi.mocked(submitAgentRun).mock.calls[0][0].director).not.toHaveProperty('scopeId')
  } finally {
    await f.close()
  }
})

it('only admits on explicit submit, after the pending document has been saved', async () => {
  const f = await fixture()
  try {
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(f.persistence.beforeOperation).not.toHaveBeenCalled()
    vi.mocked(submitAgentRun).mockImplementation(async () => {
      f.events.push('post')
      throw new Error('lost response')
    })
    await act(async () => f.get().submit())
    const submitted = vi.mocked(submitAgentRun).mock.calls[0][0]
    expect(f.events).toEqual(['saved', 'post'])
    expect(submitted).toMatchObject({
      requestId: f.document().generation!.requestId,
      modelId: f.model.id,
      modelRevision: 'v1',
      text: '',
      expectedRevision: 0,
      director: {
        ...f.context,
        nodeId: f.id,
        documentUpdatedAt: f.document().generation!.documentUpdatedAt,
      },
    })
    expect(f.document().generation!.documentUpdatedAt).toBe(f.document().updatedAt)
    expect(f.accepted).not.toHaveBeenCalled()
    expect(f.get().error).toBe('lost response')
  } finally {
    await f.close()
  }
})

it('resumes an unknown response with the original request and frozen input despite newer edits and lease context', async () => {
  const f = await fixture()
  try {
    vi.mocked(submitAgentRun).mockRejectedValue(new Error('lost response'))
    await act(async () => f.get().submit())
    const first = vi.mocked(submitAgentRun).mock.calls[0][0]
    await act(async () => {
      f.editor.commands.edit(f.id, '新的输入')
      f.editor.commands.setDirector(f.id, { ...f.document(), updatedAt: '2026-11-02T12:00:00Z' })
    })
    vi.mocked(f.persistence.beforeOperation).mockResolvedValue({
      ...f.context,
      canvasRevision: 8,
      leaseGeneration: 2,
    })
    await act(async () => f.get().submit(true))
    const second = vi.mocked(submitAgentRun).mock.calls[1][0]
    expect(second).toEqual({
      ...first,
      director: { ...first.director!, canvasRevision: 8, leaseGeneration: 2 },
    })
    expect(f.document().generation!.prompt).toBe('雨夜街角，两人相向而立')
    expect(f.editor.read().nodes[0].data.prompt).toBe('新的输入')
  } finally {
    await f.close()
  }
})

it('opens the accepted task after admission and loads its real run status', async () => {
  const f = await fixture()
  try {
    vi.mocked(submitAgentRun).mockImplementation(async () => f.detail('queued').run)
    vi.mocked(getAgentRequest).mockImplementation(async () => f.detail('queued'))
    await act(async () => f.get().submit())
    await act(settle)
    expect(f.accepted).toHaveBeenCalledOnce()
    expect(f.get().running).toBe(true)
    expect(f.get().detail.data?.run.requestId).toBe(f.document().generation!.requestId)
    expect(getAgentDirectorPreview).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})

it('blocks new admission after catalog refresh fails even with cached models', async () => {
  const f = await fixture()
  try {
    vi.mocked(getDirectorModelCatalog).mockRejectedValue(new Error('catalog failed'))
    await act(async () => {
      await f.get().catalog.refetch()
      await settle()
    })
    await act(settle)
    expect(f.get().catalog.data?.available).toBe(true)
    expect(f.get().catalog.isError).toBe(true)
    await act(async () => f.get().submit())
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(f.document().generation).toBeUndefined()
  } finally {
    await f.close()
  }
})

it('automatically applies a completed valid scene once and flushes it through canvas persistence', async () => {
  const f = await fixture({ request: 'pending' })
  try {
    const result = f.result()
    vi.mocked(getAgentDirectorPreview).mockResolvedValue(result)
    await f.succeed()
    expect(f.document()).toEqual(result.director)
    expect(f.persistence.flush).toHaveBeenCalledOnce()
    expect(getAgentDirectorPreview).toHaveBeenCalledOnce()
    await act(async () => {
      await f.get().detail.refetch()
      await settle()
    })
    expect(getAgentDirectorPreview).toHaveBeenCalledOnce()
    expect(submitAgentRun).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})

it.each([
  'prompt',
  'scene',
  'deleted',
  'readonly',
  'hydration',
  'reference-added',
  'reference-removed',
  'reference-replaced',
] as const)(
  'does not overwrite %s changes made while a completed scene is loading',
  async (change) => {
    const f = await fixture({
      request: 'pending',
      panorama: ['reference-removed', 'reference-replaced'].includes(change),
    })
    try {
      const preview = deferred<Awaited<ReturnType<typeof getAgentDirectorPreview>>>()
      const result = f.result()
      vi.mocked(getAgentDirectorPreview).mockReturnValue(preview.promise)
      await f.succeed()
      expect(getAgentDirectorPreview).toHaveBeenCalledOnce()
      await act(async () => {
        if (change === 'prompt') f.editor.commands.edit(f.id, '保留新的提示词')
        if (change === 'scene')
          f.editor.commands.setDirector(f.id, {
            ...f.document(),
            project: {
              ...f.document().project,
              scene: { ...f.document().project.scene, backgroundColor: '#445566' },
            },
          })
        if (change === 'deleted') f.editor.commands.removeNodes([f.id])
        if (change === 'readonly') f.editor.commands.setWritable(false)
        if (change === 'hydration') f.editor.commands.load(f.editor.snapshot())
        if (change === 'reference-added') addPanorama(f.editor, f.id)
        if (change === 'reference-removed')
          f.editor.commands.removeEdges([f.editor.read().edges[0].id])
        if (change === 'reference-replaced')
          f.editor.document.setState((state) => ({
            nodes: state.nodes.map((node) =>
              node.type === 'image' && node.data.result
                ? {
                    ...node,
                    data: {
                      ...node.data,
                      result: {
                        ...node.data.result,
                        id: crypto.randomUUID(),
                        url: '/new-reference.png',
                      },
                    },
                  }
                : node,
            ),
          }))
      })
      const snapshot = f.editor.snapshot()
      await act(async () => {
        preview.resolve(result)
        await settle()
      })
      expect(f.editor.snapshot()).toEqual(snapshot)
      expect(f.persistence.flush).not.toHaveBeenCalled()
      expect(f.get().error).not.toBe('')
      expect(submitAgentRun).not.toHaveBeenCalled()
    } finally {
      await f.close()
    }
  },
)

it('restores an already applied request without applying or submitting it again', async () => {
  const f = await fixture({ request: 'applied' })
  try {
    await f.succeed()
    expect(getAgentDirectorPreview).not.toHaveBeenCalled()
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(f.persistence.flush).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})

it('stops the existing run without issuing another generation request', async () => {
  const f = await fixture({ request: 'pending' })
  try {
    const running = f.detail('running')
    vi.mocked(getAgentRequest).mockResolvedValue(running)
    await act(async () => {
      await f.get().detail.refetch()
      await settle()
    })
    vi.mocked(getAgentRequest).mockResolvedValue({
      ...running,
      run: { ...running.run, status: 'cancelled' },
    })
    await act(async () => f.get().stop())
    expect(stopAgentRun).toHaveBeenCalledExactlyOnceWith(running.run.id)
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(getAgentDirectorPreview).not.toHaveBeenCalled()
    expect(f.document().generation!.status).toBe('pending')
    expect(f.get().running).toBe(false)
  } finally {
    await f.close()
  }
})

it.each(['unavailable', 'vision'] as const)(
  'rejects admission when %s models are unavailable',
  async (reason) => {
    const f = await fixture(
      reason === 'unavailable' ? { catalog: { available: false, models: [] } } : { panorama: true },
    )
    try {
      await act(async () => f.get().submit())
      expect(submitAgentRun).not.toHaveBeenCalled()
      expect(f.persistence.beforeOperation).not.toHaveBeenCalled()
      expect(f.document().generation).toBeUndefined()
      expect(f.get().error).toContain(reason === 'vision' ? '支持图片' : '可用的文本模型')
    } finally {
      await f.close()
    }
  },
)

it('retains the pending request when saving fails and never admits unsaved input', async () => {
  const f = await fixture()
  try {
    vi.mocked(f.persistence.beforeOperation).mockRejectedValue(new Error('save failed'))
    await act(async () => f.get().submit())
    expect(f.document().generation!.status).toBe('pending')
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(f.get().error).toBe('save failed')
  } finally {
    await f.close()
  }
})

it('does not apply malformed or mismatched results and preserves a valid draft after flush failure', async () => {
  const f = await fixture({ request: 'pending' })
  try {
    const original = structuredClone(f.document())
    vi.mocked(getAgentDirectorPreview).mockResolvedValue({
      ...f.result(),
      requestId: crypto.randomUUID(),
    })
    await act(async () => f.get().apply())
    expect(f.document()).toEqual(original)
    expect(f.get().error).toContain('不合法')
    vi.mocked(getAgentDirectorPreview).mockResolvedValue(f.result())
    vi.mocked(f.persistence.flush).mockRejectedValue(new Error('flush failed'))
    await act(async () => f.get().apply())
    expect(f.document().generation!.status).toBe('applied')
    expect(f.get().error).toBe('flush failed')
    expect(submitAgentRun).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})

it('preserves a draft typed while submission is in flight', async () => {
  const f = await fixture()
  try {
    const admission = deferred<Awaited<ReturnType<typeof submitAgentRun>>>()
    vi.mocked(submitAgentRun).mockReturnValue(admission.promise)
    vi.mocked(getAgentRequest).mockImplementation(async () => f.detail('queued'))
    let sent!: Promise<void>
    await act(async () => {
      sent = f.get().submit()
      await settle()
    })
    await act(async () => f.get().setDraft('下一轮草稿'))
    await act(async () => {
      admission.resolve(f.detail('queued').run)
      await sent
    })
    expect(f.editor.read().nodes[0].data.prompt).toBe('下一轮草稿')
    expect(f.document().generation!.prompt).toBe('雨夜街角，两人相向而立')
    expect(f.get().running).toBe(true)
  } finally {
    await f.close()
  }
})

it('clears only the accepted draft, independently of the active run', async () => {
  const f = await fixture()
  try {
    vi.mocked(submitAgentRun).mockImplementation(async () => f.detail('queued').run)
    vi.mocked(getAgentRequest).mockImplementation(async () => f.detail('queued'))
    await act(async () => f.get().submit())
    expect(f.editor.read().nodes[0].data.prompt).toBe('')
    expect(f.get().chatOpen).toBe(true)
    await act(async () => f.get().setDraft('等任务完成再发送'))
    expect(f.get().canSend).toBe(false)
    expect(f.editor.read().nodes[0].data.prompt).toBe('等任务完成再发送')
  } finally {
    await f.close()
  }
})

it('applies a modern scene without overwriting an unsent draft', async () => {
  const f = await fixture({ request: 'pending', modern: true })
  try {
    vi.mocked(getAgentDirectorPreview).mockResolvedValue(f.result())
    await act(async () => f.get().setDraft('下一轮的修改'))
    await f.succeed()
    expect(f.document().generation!.status).toBe('applied')
    expect(f.editor.read().nodes[0].data.prompt).toBe('下一轮的修改')
    expect(f.persistence.flush).toHaveBeenCalledOnce()
  } finally {
    await f.close()
  }
})

it('retries a failed save without submitting or applying the scene again', async () => {
  const f = await fixture({ request: 'pending', modern: true })
  try {
    vi.mocked(getAgentDirectorPreview).mockResolvedValue(f.result())
    vi.mocked(f.persistence.flush).mockRejectedValueOnce(new Error('save unavailable'))
    await f.succeed()
    expect(f.get().issue?.kind).toBe('save')
    expect(f.get().application?.saved).toBe(false)
    await act(async () => f.get().retrySave())
    expect(f.get().application?.saved).toBe(true)
    expect(f.get().issue).toBeNull()
    expect(getAgentDirectorPreview).toHaveBeenCalledOnce()
    expect(submitAgentRun).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})

it('previews a conflicting result and checks scene changes again before confirmation', async () => {
  const f = await fixture({ request: 'pending', modern: true })
  try {
    vi.mocked(getAgentDirectorPreview).mockRejectedValueOnce(
      new APIError(409, 'agent_session_changed'),
    )
    await f.succeed()
    const result = f.result()
    vi.mocked(getAgentDirectorPreview).mockResolvedValue(result)
    await act(async () => f.get().inspect(f.get().turns[0]))
    expect(f.get().preview?.director).toEqual(result.director)
    expect(f.document().generation!.status).toBe('pending')
    await act(async () =>
      f.editor.commands.setDirector(f.id, { ...f.document(), updatedAt: '2026-11-03T00:00:00Z' }),
    )
    await act(async () => f.get().confirmPreview())
    expect(f.get().error).toContain('再次发生修改')
    expect(f.persistence.flush).not.toHaveBeenCalled()
    await act(async () => f.get().inspect(f.get().turns[0]))
    await act(async () => f.get().confirmPreview())
    expect(f.document().generation!.status).toBe('applied')
    expect(f.persistence.flush).toHaveBeenCalledOnce()
    expect(submitAgentRun).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})

it('keeps the current scene durably and does not auto apply after dismissal', async () => {
  const f = await fixture({ request: 'pending', modern: true })
  try {
    vi.mocked(getAgentDirectorPreview).mockRejectedValue(new APIError(409, 'agent_session_changed'))
    await f.succeed()
    const project = f.document().project
    await act(async () => f.get().keepCurrent(f.get().turns[0]))
    expect(f.document().project).toEqual(project)
    expect(f.document().generation!.status).toBe('dismissed')
    expect(f.persistence.flush).toHaveBeenCalledOnce()
    await act(async () => f.get().detail.refetch())
    expect(getAgentDirectorPreview).toHaveBeenCalledOnce()
  } finally {
    await f.close()
  }
})

it('distinguishes a definite admission conflict from an unknown response and rechecks the conversation', async () => {
  const f = await fixture()
  try {
    vi.mocked(submitAgentRun).mockRejectedValue(new APIError(409, 'agent_session_changed'))
    await act(async () => f.get().submit())
    expect(f.get().unknownAdmission).toBe(false)
    expect(f.editor.read().nodes[0].data.prompt).toBe('雨夜街角，两人相向而立')
    expect(getDirectorConversation).toHaveBeenCalledTimes(2)
    expect(submitAgentRun).toHaveBeenCalledOnce()
  } finally {
    await f.close()
  }
})

it('retains editing when an old prepared result conflicts with the current scene', async () => {
  const f = await fixture({ request: 'pending', modern: true })
  try {
    vi.mocked(getAgentDirectorPreview).mockRejectedValue(
      new APIError(409, 'canvas_revision_changed'),
    )
    vi.mocked(getAgentRequest).mockImplementation(async () => f.detail('succeeded'))
    await act(async () => {
      await f.get().detail.refetch()
      await settle()
    })
    expect(getAgentDirectorPreview).toHaveBeenCalled()
    expect(f.get().issue?.kind).toBe('conflict')
    expect(f.persistence.rejectExternalWrite).not.toHaveBeenCalled()
    expect(f.editor.read().writable).toBe(true)
    expect(f.document().generation?.status).toBe('pending')
  } finally {
    await f.close()
  }
})

it('waits for a newly created director node to save before reading its conversation', async () => {
  const saving = deferred<void>()
  const f = await fixture({ initialSave: saving.promise })
  try {
    expect(f.persistence.flush).toHaveBeenCalledOnce()
    expect(getDirectorConversation).not.toHaveBeenCalled()
    expect(f.get().conversation.isPending).toBe(true)
    await act(async () => {
      saving.resolve()
      await settle()
    })
    expect(getDirectorConversation).toHaveBeenCalledOnce()
    expect(f.get().conversation.data).toEqual({ sessionId: '', sessions: [], turns: [] })
    expect(f.get().conversation.isError).toBe(false)
    expect(submitAgentRun).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})
