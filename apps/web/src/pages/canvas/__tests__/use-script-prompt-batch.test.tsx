// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useScriptPromptBatch } from '@/pages/canvas/hooks/use-script-prompt-batch'
import { scriptPromptBatchProgress } from '@/pages/canvas/editor/script/prompt-batch'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { createScriptShot } from '@/pages/canvas/editor/script/document'
import {
  getScriptModelCatalog,
  getAgentRequest,
  getAgentScriptPreview,
  submitAgentRun,
} from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { AgentRun, AgentRunDetail } from '@opengencanvas/client/types/agent'

vi.mock('@/pages/agent/services/agent', () => ({
  getScriptModelCatalog: vi.fn<typeof getScriptModelCatalog>(),
  getAgentRequest: vi.fn<typeof getAgentRequest>(),
  getAgentScriptPreview: vi.fn<typeof getAgentScriptPreview>(),
  submitAgentRun: vi.fn<typeof submitAgentRun>(),
}))
afterEach(() => vi.resetAllMocks())

async function fixture(count = 41) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const editor = createCanvasEditor()
  editor.commands.add('script', { x: 0, y: 0 })
  const id = editor.read().nodes[0].id
  const doc = editor.read().nodes[0].data.script!
  editor.commands.setScript(id, {
    ...doc,
    shots: Array.from({ length: count }, (_, i) => ({
      ...createScriptShot(),
      description: `镜头 ${i + 1}`,
    })),
  })
  const model = { id: crypto.randomUUID(), revision: 'v1', name: '文本模型', supportsImages: false }
  vi.mocked(getScriptModelCatalog).mockResolvedValue({ available: true, models: [model] })
  const runs = new Map<string, AgentRun>()
  const order: string[] = []
  vi.mocked(getAgentRequest).mockImplementation(async (requestId) => {
    const run = runs.get(requestId)
    if (!run) throw new APIError(404, 'agent_not_found')
    return { run } as AgentRunDetail
  })
  vi.mocked(submitAgentRun).mockImplementation(async (input) => {
    order.push(`submit:${input.requestId}`)
    const run = {
      id: crypto.randomUUID(),
      requestId: input.requestId,
      status: 'succeeded',
      modelId: model.id,
      modelRevision: model.revision,
    } as AgentRun
    runs.set(input.requestId, run)
    return run
  })
  const read = () => editor.read().nodes.find((n) => n.id === id)!
  vi.mocked(getAgentScriptPreview).mockImplementation(async (requestId) => {
    const before = read().data.script!
    return {
      requestId,
      script: {
        ...before,
        revision: before.revision + 1,
        draft: undefined,
        shots: before.shots.map((s) =>
          before.draft?.shotIds?.includes(s.id)
            ? {
                ...s,
                imagePrompt: `图片:${s.description}`,
                videoPrompt: `视频:${s.description}`,
                composed: true,
                imagePromptState: 'synced',
                videoPromptState: 'synced',
              }
            : s,
        ),
      },
    }
  })
  const flush = vi.fn<CanvasSaveController['flush']>().mockResolvedValue(undefined),
    beforeOperation = vi.fn<CanvasSaveController['beforeOperation']>().mockResolvedValue({
      canvasId: crypto.randomUUID(),
      canvasRevision: 1,
      sessionId: crypto.randomUUID(),
      leaseGeneration: 1,
    }),
    applyAgentBatch = vi
      .fn<CanvasSaveController['applyAgentBatch']>()
      .mockImplementation(async (batch) => {
        order.push(`apply:${batch.scriptApply!.requestId}`)
        const data = batch.nodes.update[0].changes.data!
        expect(
          data.scriptView!.promptBatch!.chunks.find(
            (c) => c.requestId === batch.scriptApply!.requestId,
          )?.status,
        ).toBe('applied')
        editor.commands.setScript(id, data.script!)
        editor.commands.setScriptView(id, data.scriptView!)
      }),
    rejectExternalWrite = vi.fn<CanvasSaveController['rejectExternalWrite']>()
  const persistence = {
    flush,
    beforeOperation,
    applyAgentBatch,
    rejectExternalWrite,
  } as unknown as CanvasSaveController
  let hook!: ReturnType<typeof useScriptPromptBatch>, root: Root
  function Probe() {
    const value = useScriptPromptBatch(editor, id, persistence)
    useEffect(() => {
      hook = value
    })
    return null
  }
  const mount = async () => {
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Probe />))
  }
  await mount()
  return {
    editor,
    id,
    model,
    read,
    runs,
    order,
    flush,
    beforeOperation,
    applyAgentBatch,
    shotIds: read().data.script!.shots.map((s) => s.id),
    get: () => hook,
    remount: async () => {
      await act(async () => root.unmount())
      await mount()
    },
    close: async () => {
      await act(async () => root.unmount())
      editor.queryClient.clear()
    },
  }
}

it('splits 41 targets into 20/20/1 and commits each canonical result and progress before the next submission', async () => {
  const f = await fixture()
  try {
    expect(submitAgentRun).not.toHaveBeenCalled()
    await act(async () => f.get().start(f.shotIds, f.model.id))
    expect(
      vi.mocked(submitAgentRun).mock.calls.map(([input]) => input.script?.shotIds?.length),
    ).toEqual([20, 20, 1])
    expect(f.order.map((s) => s.split(':')[0])).toEqual([
      'submit',
      'apply',
      'submit',
      'apply',
      'submit',
      'apply',
    ])
    expect(f.get().plan!.chunks.every((c) => c.status === 'applied')).toBe(true)
    expect(f.read().data.script!.shots.every((s) => s.imagePromptState === 'synced')).toBe(true)
    expect(f.get().running).toBe(false)
    expect(f.get().error).toBe('')
  } finally {
    await f.close()
  }
})

it('pauses an unknown POST, does not generate on refresh, and explicitly resumes with the same request identity', async () => {
  const f = await fixture(21)
  try {
    vi.mocked(submitAgentRun).mockRejectedValueOnce(new Error('response lost'))
    await act(async () => f.get().start(f.shotIds, f.model.id))
    const first = vi.mocked(submitAgentRun).mock.calls[0][0]
    expect(f.get().plan!.chunks.map((c) => c.status)).toEqual(['unknown', 'pending'])
    expect(f.get().running).toBe(false)
    await f.remount()
    expect(submitAgentRun).toHaveBeenCalledTimes(1)
    expect(f.get().running).toBe(false)
    await act(async () => f.get().resume())
    expect(vi.mocked(submitAgentRun).mock.calls[1][0]).toEqual(first)
    expect(submitAgentRun).toHaveBeenCalledTimes(3)
    expect(f.get().plan!.chunks.every((c) => c.status === 'applied')).toBe(true)
  } finally {
    await f.close()
  }
})

it('reconciles an accepted unknown response using GET and never resubmits that billed request', async () => {
  const f = await fixture(1)
  try {
    vi.mocked(submitAgentRun).mockImplementationOnce(async (input) => {
      f.runs.set(input.requestId, {
        id: crypto.randomUUID(),
        requestId: input.requestId,
        status: 'succeeded',
      } as AgentRun)
      throw new Error('accepted response lost')
    })
    await act(async () => f.get().start(f.shotIds, f.model.id))
    await act(async () => f.get().resume())
    expect(submitAgentRun).toHaveBeenCalledTimes(1)
    expect(f.get().plan!.chunks[0].status).toBe('applied')
    expect(f.applyAgentBatch).toHaveBeenCalledOnce()
  } finally {
    await f.close()
  }
})

it('never submits the next shard after failure or an unconfirmed result save', async () => {
  const f = await fixture(21)
  try {
    f.applyAgentBatch.mockRejectedValue(new Error('save response lost'))
    await act(async () => f.get().start(f.shotIds, f.model.id))
    expect(submitAgentRun).toHaveBeenCalledTimes(1)
    expect(f.get().plan!.chunks.map((c) => c.status)).toEqual(['submitted', 'pending'])
    expect(f.get().error).toContain('save response lost')
    expect(f.get().running).toBe(false)
  } finally {
    await f.close()
  }
})

it('refuses to apply over newer shot edits and leaves later shards pending', async () => {
  const f = await fixture(21)
  try {
    vi.mocked(getAgentScriptPreview).mockImplementationOnce(async (requestId) => {
      const doc = f.read().data.script!
      f.editor.commands.setScript(f.id, {
        ...doc,
        revision: doc.revision + 1,
        shots: doc.shots.map((s, i) => (i ? s : { ...s, description: '用户刚改的镜头' })),
      })
      return { requestId, script: { ...doc, revision: doc.revision + 1, draft: undefined } }
    })
    await act(async () => f.get().start(f.shotIds, f.model.id))
    expect(f.applyAgentBatch).not.toHaveBeenCalled()
    expect(f.read().data.script!.shots[0].description).toBe('用户刚改的镜头')
    expect(submitAgentRun).toHaveBeenCalledTimes(1)
    expect(f.get().error).toContain('新编辑')
  } finally {
    await f.close()
  }
})

it('does not resubmit a failed accepted task when continuing its original request', async () => {
  const f = await fixture(21)
  try {
    vi.mocked(submitAgentRun).mockImplementation(async (input) => {
      const run = {
        id: crypto.randomUUID(),
        requestId: input.requestId,
        status: 'failed',
      } as AgentRun
      f.runs.set(input.requestId, run)
      return run
    })
    await act(async () => f.get().start(f.shotIds, f.model.id))
    await act(async () => f.get().resume())
    expect(submitAgentRun).toHaveBeenCalledTimes(1)
    expect(f.applyAgentBatch).not.toHaveBeenCalled()
    expect(f.get().plan!.chunks.map((c) => c.status)).toEqual(['failed', 'pending'])
  } finally {
    await f.close()
  }
})

it('pauses an in-flight admission without submitting another shard, and refresh waits for an explicit continuation', async () => {
  const f = await fixture(21)
  try {
    let accept!: (run: AgentRun) => void
    vi.mocked(submitAgentRun).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          accept = resolve
        }),
    )
    let starting!: Promise<void>
    await act(async () => {
      starting = f.get().start(f.shotIds, f.model.id)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(submitAgentRun).toHaveBeenCalledOnce()
    const input = vi.mocked(submitAgentRun).mock.calls[0][0]
    await act(async () => f.get().pause())
    await f.remount()
    const accepted = {
      id: crypto.randomUUID(),
      requestId: input.requestId,
      status: 'succeeded',
    } as AgentRun
    f.runs.set(input.requestId, accepted)
    await act(async () => {
      accept(accepted)
      await starting
    })
    expect(f.applyAgentBatch).not.toHaveBeenCalled()
    expect(submitAgentRun).toHaveBeenCalledOnce()
    expect(f.get().running).toBe(false)
    await act(async () => f.get().resume())
    expect(submitAgentRun).toHaveBeenCalledTimes(2)
    expect(f.get().plan!.chunks.every((c) => c.status === 'applied')).toBe(true)
  } finally {
    await f.close()
  }
})

it('allows explicitly discarding a definitely rejected request, but preserves an unknown admission identity', async () => {
  const f = await fixture(21)
  try {
    vi.mocked(submitAgentRun).mockRejectedValueOnce(new APIError(400, 'invalid_agent_input'))
    await act(async () => f.get().start(f.shotIds, f.model.id))
    expect(f.get().plan!.chunks[0].status).toBe('failed')
    await act(async () => f.get().discard())
    expect(f.get().plan).toBeUndefined()
    expect(f.read().data.script!.draft).toBeUndefined()
    vi.mocked(submitAgentRun).mockRejectedValueOnce(new Error('unknown response'))
    await act(async () => f.get().start(f.shotIds, f.model.id))
    const requestId = f.read().data.script!.draft!.requestId
    await act(async () => f.get().discard())
    expect(f.get().plan!.chunks[0].status).toBe('unknown')
    expect(f.read().data.script!.draft!.requestId).toBe(requestId)
    expect(submitAgentRun).toHaveBeenCalledTimes(2)
  } finally {
    await f.close()
  }
})

it('applies a partial result once, pauses the remaining shards and preserves a truthful review count after refresh', async () => {
  const f = await fixture(21)
  try {
    vi.mocked(getAgentScriptPreview).mockImplementationOnce(async (requestId) => {
      const doc = f.read().data.script!,
        first = doc.draft!.shotIds![0]
      return {
        requestId,
        script: {
          ...doc,
          revision: doc.revision + 1,
          draft: undefined,
          shots: doc.shots.map((shot) =>
            shot.id === first
              ? {
                  ...shot,
                  imagePrompt: '有效图片提示词',
                  videoPrompt: '有效视频提示词',
                  composed: true,
                  imagePromptState: 'synced',
                  videoPromptState: 'synced',
                }
              : doc.draft!.shotIds!.includes(shot.id)
                ? { ...shot, composed: false, imagePromptState: 'stale', videoPromptState: 'stale' }
                : shot,
          ),
        },
      }
    })
    await act(async () => f.get().start(f.shotIds, f.model.id))
    expect(submitAgentRun).toHaveBeenCalledOnce()
    expect(f.applyAgentBatch).toHaveBeenCalledOnce()
    expect(f.get().plan!.chunks.map((chunk) => chunk.status)).toEqual(['applied', 'pending'])
    expect(f.get().error).toContain('19/20 个镜头需核对')
    expect(f.get().error).toContain('后续批次已暂停')
    expect(f.get().running).toBe(false)
    const progress = () => scriptPromptBatchProgress(f.get().plan!, f.read().data.script!)
    expect(progress()).toMatchObject({ appliedChunks: 1, readyShots: 1, allApplied: false })
    expect(progress().reviewShotIds).toEqual(f.shotIds.slice(1, 20))
    await f.remount()
    expect(submitAgentRun).toHaveBeenCalledOnce()
    expect(progress().readyShots).toBe(1)
    expect(progress().reviewShotIds).toHaveLength(19)
    await act(async () => f.get().resume())
    expect(submitAgentRun).toHaveBeenCalledTimes(2)
    expect(vi.mocked(submitAgentRun).mock.calls[1][0].script?.shotIds).toEqual(f.shotIds.slice(20))
    expect(progress()).toMatchObject({ appliedChunks: 2, readyShots: 2, allApplied: true })
    expect(progress().reviewShotIds).toHaveLength(19)
  } finally {
    await f.close()
  }
})
