// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { afterEach, expect, it, vi } from 'vitest'
import { useScriptDraft } from '@/pages/canvas/hooks/use-script-draft'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { changeScript } from '@/pages/canvas/editor/script/document'
import {
  getScriptModelCatalog,
  getAgentRequest,
  getAgentScriptPreview,
  submitAgentRun,
  type getAgentArtifact,
  type stopAgentRun,
} from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { CanvasBatch } from '@/types/canvas'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

vi.mock('@/pages/agent/services/agent', () => ({
  getScriptModelCatalog: vi.fn<typeof getScriptModelCatalog>(),
  getAgentRequest: vi.fn<typeof getAgentRequest>(),
  getAgentScriptPreview: vi.fn<typeof getAgentScriptPreview>(),
  submitAgentRun: vi.fn<typeof submitAgentRun>(),
  getAgentArtifact: vi.fn<typeof getAgentArtifact>(),
  stopAgentRun: vi.fn<typeof stopAgentRun>(),
}))
afterEach(() => vi.resetAllMocks())

async function fixture() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const editor = createCanvasEditor()
  editor.commands.add('script', { x: 0, y: 0 })
  const id = editor.read().nodes[0].id
  const doc = editor.read().nodes[0].data.script!
  editor.commands.setScript(id, { ...doc, brief: '海边的日出' })
  vi.mocked(getScriptModelCatalog).mockResolvedValue({
    available: true,
    models: [
      { id: crypto.randomUUID(), revision: 'v1', name: 'Text fixture', supportsImages: false },
    ],
  })
  vi.mocked(getAgentRequest).mockRejectedValue(new APIError(404, 'agent_not_found'))
  const persistence = {
    beforeOperation: vi.fn<CanvasSaveController['beforeOperation']>().mockResolvedValue({
      canvasId: crypto.randomUUID(),
      canvasRevision: 1,
      sessionId: crypto.randomUUID(),
      leaseGeneration: 1,
    }),
    applyAgentBatch: vi
      .fn<(batch: CanvasBatch) => Promise<void>>()
      .mockImplementation(async (batch) => {
        const script = batch.nodes.update[0].changes.data?.script
        if (!script) throw new Error('missing script result')
        editor.commands.setScript(id, script)
      }),
  } as unknown as CanvasSaveController
  let hook!: ReturnType<typeof useScriptDraft>
  const root = createRoot(document.createElement('div'))
  function Probe() {
    const script = useStore(editor.document, (s) => s.nodes.find((n) => n.id === id)!.data.script!)
    const value = useScriptDraft(editor, id, script, persistence)
    useEffect(() => {
      hook = value
    })
    return (
      <span>
        {value.catalog.data?.available ? 'available' : ''}:{value.catalog.status}:
        {value.detail.data?.run.status ?? value.detail.status}
      </span>
    )
  }
  await act(async () => {
    root.render(
      <QueryClientProvider client={editor.queryClient}>
        <Probe />
      </QueryClientProvider>,
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  return {
    editor,
    id,
    get: () => hook,
    persistence,
    close: async () => {
      await act(async () => root.unmount())
      editor.queryClient.clear()
    },
  }
}

it('does not POST on mount; an unknown response resumes exactly the persisted request body', async () => {
  const f = await fixture()
  try {
    expect(submitAgentRun).not.toHaveBeenCalled()
    vi.mocked(submitAgentRun).mockRejectedValue(new Error('lost response'))
    await act(async () => {
      await f.get().submit(false)
    })
    const first = vi.mocked(submitAgentRun).mock.calls[0][0]
    expect(first.text).toBe('')
    expect(first.mediaOptions).toBeUndefined()
    expect(first.script).toMatchObject({ nodeId: f.id, mode: 'full' })
    expect(f.editor.read().nodes[0].data.script!.draft!.requestId).toBe(first.requestId)
    await act(async () => {
      const doc = f.editor.read().nodes[0].data.script!
      f.editor.commands.setScript(f.id, changeScript(doc, { ...doc, brief: 'later input' }))
      f.editor.commands.add('image', { x: 20, y: 20 })
      f.editor.commands.connect(f.editor.read().nodes.at(-1)!.id, f.id)
    })
    await act(async () => {
      await f.get().submit(true)
    })
    expect(vi.mocked(submitAgentRun).mock.calls[1][0]).toEqual(first)
    await act(async () => {
      await f.get().clear()
    })
    expect(f.get().error).toContain('恢复原请求')
    expect(f.editor.read().nodes[0].data.script!.brief).toBe('later input')
  } finally {
    await f.close()
  }
})

it('accepts ordered text references as a full brief and blocks unresolved media references', async () => {
  const f = await fixture()
  try {
    await act(async () => {
      const doc = f.editor.read().nodes.find((node) => node.id === f.id)!.data.script!
      f.editor.commands.setScript(f.id, changeScript(doc, { ...doc, brief: '' }))
      f.editor.commands.add('text', { x: 20, y: 20 })
      const text = f.editor.read().nodes.at(-1)!
      f.editor.commands.edit(text.id, '纯上游故事输入')
      f.editor.commands.connect(text.id, f.id)
    })
    vi.mocked(submitAgentRun).mockRejectedValue(new APIError(400, 'agent_invalid_input'))
    await act(async () => f.get().submit(false))
    expect(submitAgentRun).toHaveBeenCalledOnce()
    expect(vi.mocked(submitAgentRun).mock.calls[0][0].script?.mode).toBe('full')
    await act(async () => f.get().clear())
    vi.mocked(submitAgentRun).mockClear()
    await act(async () => {
      f.editor.commands.add('video', { x: 40, y: 40 })
      f.editor.commands.connect(f.editor.read().nodes.at(-1)!.id, f.id)
    })
    await act(async () => f.get().submit(false))
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(f.get().error).toContain('添加图片或视频')
  } finally {
    await f.close()
  }
})

it('lets an explicitly rejected, confirmed absent request be removed and replaced', async () => {
  const f = await fixture()
  try {
    vi.mocked(submitAgentRun).mockRejectedValue(new APIError(409, 'agent_session_changed'))
    await act(async () => {
      await f.get().submit(false)
    })
    expect(f.get().rejected).toBe(true)
    await act(async () => {
      await f.get().clear()
    })
    expect(f.editor.read().nodes[0].data.script!.draft).toBeUndefined()
    expect(f.get().error).toBe('')
  } finally {
    await f.close()
  }
})

it('previews AI results without changing input and rejects applying over later edits', async () => {
  const f = await fixture()
  try {
    vi.mocked(submitAgentRun).mockRejectedValue(new Error('lost response'))
    await act(async () => {
      await f.get().submit(false)
    })
    const doc = f.editor.read().nodes[0].data.script!
    const result = {
      run: { id: crypto.randomUUID(), status: 'succeeded', requestId: doc.draft!.requestId },
      messages: [
        {
          role: 'assistant',
          content: {
            text: JSON.stringify({
              style: '水彩',
              assets: [],
              shots: [
                {
                  duration: 5,
                  description: 'AI 镜头',
                  shotSize: '全景',
                  lighting: '',
                  dialogue: '',
                  sound: '',
                  camera: '',
                  assetKeys: [],
                },
              ],
            }),
          },
        },
      ],
      steps: [],
    } as unknown as AgentRunDetail
    vi.mocked(getAgentRequest).mockResolvedValue(result)
    await act(async () => {
      await f.get().detail.refetch()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(f.get().detail.data?.run.status).toBe('succeeded')
    vi.mocked(getAgentScriptPreview).mockResolvedValue({
      requestId: doc.draft!.requestId,
      script: {
        ...doc,
        draft: undefined,
        revision: doc.revision + 1,
        style: '水彩',
        shots: [{ ...doc.shots[0], description: 'AI 镜头' }],
      },
    })
    await act(async () => {
      await f.get().loadPreview()
    })
    expect(f.get().preview!.script.shots[0].description).toBe('AI 镜头')
    expect(f.editor.read().nodes[0].data.script!.shots[0].description).toBe('')
    await act(async () => {
      f.editor.commands.setScript(f.id, changeScript(doc, { ...doc, brief: 'new user input' }))
    })
    await act(async () => f.get().apply())
    expect(f.get().error).toContain('已有新编辑')
    expect(f.editor.read().nodes[0].data.script!.brief).toBe('new user input')
    await act(async () => f.editor.commands.setWritable(false))
    await act(async () => f.get().apply())
    expect(f.get().error).toContain('只读')
  } finally {
    await f.close()
  }
})

it('persists prompt targets and mode before admission, then applies only explicit preview results', async () => {
  const f = await fixture()
  try {
    await act(async () => {
      const doc = f.editor.read().nodes[0].data.script!
      f.editor.commands.setScript(f.id, {
        ...doc,
        shots: doc.shots.map((s) => ({ ...s, description: '海边日出' })),
      })
    })
    vi.mocked(submitAgentRun).mockRejectedValue(new Error('lost response'))
    const shotId = f.editor.read().nodes[0].data.script!.shots[0].id
    await act(async () => {
      await f.get().submit(false, 'prompts', [shotId])
    })
    const draft = f.editor.read().nodes[0].data.script!.draft!
    expect(draft).toMatchObject({ mode: 'prompts', shotIds: [shotId] })
    expect(vi.mocked(submitAgentRun).mock.calls[0][0].script?.shotIds).toEqual([shotId])
    const first = vi.mocked(submitAgentRun).mock.calls[0][0]
    await act(async () => {
      await f.get().submit(true, 'assets')
    })
    expect(vi.mocked(submitAgentRun).mock.calls[1][0]).toEqual(first)
    vi.mocked(getAgentRequest).mockResolvedValue({
      run: { id: crypto.randomUUID(), status: 'succeeded', requestId: draft.requestId },
      messages: [
        {
          role: 'assistant',
          content: {
            text: JSON.stringify({
              shots: [{ id: shotId, imagePrompt: '日出的沙滩', videoPrompt: '海浪轻拍，镜头推进' }],
            }),
          },
        },
      ],
      steps: [],
    } as unknown as AgentRunDetail)
    await act(async () => {
      await f.get().detail.refetch()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    const original = f.editor.read().nodes[0].data.script!
    vi.mocked(getAgentScriptPreview).mockResolvedValue({
      requestId: draft.requestId,
      script: {
        ...original,
        draft: undefined,
        revision: original.revision + 1,
        shots: [
          {
            ...original.shots[0],
            imagePrompt: '日出的沙滩',
            videoPrompt: '海浪轻拍，镜头推进',
            composed: true,
          },
        ],
      },
    })
    await act(async () => {
      await f.get().loadPreview()
    })
    expect(f.editor.read().nodes[0].data.script!.shots[0].imagePrompt).toBe('')
    await act(async () => f.get().apply())
    const applied = f.editor.read().nodes[0].data.script!
    expect(applied.draft).toBeUndefined()
    expect(f.persistence.applyAgentBatch).toHaveBeenCalledWith(
      expect.objectContaining({ scriptApply: { nodeId: f.id, requestId: draft.requestId } }),
    )
    expect(applied.shots[0]).toMatchObject({
      id: shotId,
      description: '海边日出',
      imagePrompt: '日出的沙滩',
      composed: true,
    })
  } finally {
    await f.close()
  }
})

it('blocks new admission after catalog refresh fails even when cached data remains available', async () => {
  const f = await fixture()
  try {
    vi.mocked(getScriptModelCatalog).mockRejectedValue(new Error('catalog read failed'))
    await act(async () => {
      await f.get().catalog.refetch()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(f.get().catalog.data?.available).toBe(true)
    expect(f.get().catalog.isError).toBe(true)
    await act(async () => {
      await f.get().submit(false)
    })
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(f.editor.read().nodes[0].data.script!.draft).toBeUndefined()
    expect(f.get().error).toContain('读取失败')
  } finally {
    await f.close()
  }
})
