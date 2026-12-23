// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ScriptPromptBatchControl } from '@/pages/canvas/components/nodes/script/prompt-batch-control'
import { createScriptDocument, createScriptShot } from '@/pages/canvas/editor/script/document'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import type { ScriptPromptBatch } from '@/pages/canvas/hooks/use-script-prompt-batch'

it('separates applied batch count from usable prompts and keeps omitted or stale shots visible', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  const doc = createScriptDocument()
  doc.shots = [
    {
      ...createScriptShot(),
      imagePrompt: '图片',
      videoPrompt: '视频',
      composed: true,
      imagePromptState: 'synced',
      videoPromptState: 'synced',
    },
    createScriptShot(),
    {
      ...createScriptShot(),
      imagePrompt: '旧图片',
      videoPrompt: '旧视频',
      imagePromptState: 'stale',
      videoPromptState: 'stale',
    },
  ]
  const ids = doc.shots.map((shot) => shot.id)
  const plan: ScriptPromptBatch = {
    id: crypto.randomUUID(),
    modelId: crypto.randomUUID(),
    modelRevision: 'v1',
    shotIds: ids,
    createdAt: '2026-11-02T00:00:00Z',
    chunks: [
      {
        requestId: crypto.randomUUID(),
        taskId: crypto.randomUUID(),
        status: 'applied',
        shotIds: ids,
      },
    ],
  }
  const controller = {
    doc,
    promptBatch: { plan, running: false, error: '' },
    locked: false,
    writable: true,
    ai: { busy: false, catalog: { data: { available: true } } },
  } as unknown as ScriptNodeController
  const host = document.createElement('div'),
    root = createRoot(host)
  document.body.append(host)
  try {
    await act(async () =>
      root.render(<ScriptPromptBatchControl controller={controller} shotIds={ids} />),
    )
    expect(host.textContent).toContain('可用 1/3 镜头 · 已应用 1/1 批')
    expect(host.textContent).toContain('待核对镜头：2、3')
    expect(host.textContent).not.toContain('继续批次')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
