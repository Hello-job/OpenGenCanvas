// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { getAgentRequest, submitAgentRun } from '@/pages/agent/services/agent'
import { pendingAgentKey } from '@/pages/agent/session/submission'
import { useAgentSubmission } from '@/pages/agent/hooks/use-agent-submission'
import type { AgentInput, AgentRun } from '@opengencanvas/client/types/agent'

vi.mock('@/pages/agent/services/agent', () => ({
  getAgentRequest: vi.fn<typeof getAgentRequest>(),
  submitAgentRun: vi.fn<typeof submitAgentRun>(),
}))

const input: AgentInput = {
  requestId: 'aaaaaaaa-0000-4000-8000-000000000001',
  modelId: 'aaaaaaaa-0000-4000-8000-000000000002',
  modelRevision: 'chat-v1:1',
  expectedRevision: 0,
  text: '保存这段输入',
}
const run = { id: 'run-1', sessionId: 'session-1', status: 'queued' } as AgentRun
const userId = 'submission-user'
let current: ReturnType<typeof useAgentSubmission>
let root: Root
let host: HTMLDivElement

function Harness({
  onAccepted,
  canvasId,
}: {
  onAccepted: (run: AgentRun) => Promise<void>
  canvasId?: string
}) {
  const submission = useAgentSubmission(userId, onAccepted, canvasId)
  useLayoutEffect(() => {
    current = submission
  })
  return null
}
async function render(onAccepted = vi.fn<(run: AgentRun) => Promise<void>>(async () => {})) {
  await act(async () => {
    root.render(createElement(Harness, { onAccepted }))
  })
  return onAccepted
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  sessionStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.mocked(getAgentRequest).mockRejectedValue(new APIError(404, 'agent_not_found'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('Agent submission lifecycle', () => {
  it('does not recover an in-flight POST when the parent changes its callback', async () => {
    await render()
    const response = deferred<AgentRun>()
    vi.mocked(submitAgentRun).mockReturnValue(response.promise)
    let sending!: Promise<void>
    await act(async () => {
      sending = current.send(input)
    })
    const latestCallback = await render()
    expect(getAgentRequest).not.toHaveBeenCalled()
    expect(current.error).toBe('')
    await act(async () => {
      response.resolve(run)
      await sending
    })
    expect(latestCallback).toHaveBeenCalledWith(run)
    expect(current.pending).toBeNull()
    expect(current.error).toBe('')
    expect(sessionStorage.getItem(pendingAgentKey(userId))).toBeNull()
  })

  it('checks a saved unknown request once and only resubmits its exact body after explicit retry', async () => {
    sessionStorage.setItem(pendingAgentKey(userId), JSON.stringify(input))
    await render()
    await render()
    expect(getAgentRequest).toHaveBeenCalledTimes(1)
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(current.pending).toEqual(input)
    expect(current.text).toBe(input.text)
    expect(current.error).toBe('')
    expect(current.recovery).toBe('missing')
    vi.mocked(submitAgentRun).mockResolvedValue(run)
    await act(async () => {
      await current.send(current.pending!)
    })
    expect(submitAgentRun).toHaveBeenCalledExactlyOnceWith(input)
    expect(getAgentRequest).toHaveBeenCalledTimes(2)
    expect(current.pending).toBeNull()
    expect(current.recovery).toBeNull()
    expect(current.error).toBe('')
  })

  it('recovers a lost response by lookup without issuing another POST', async () => {
    await render()
    vi.mocked(submitAgentRun).mockRejectedValue(new TypeError('response lost'))
    await act(async () => {
      await current.send(input)
    })
    expect(current.pending).toEqual(input)
    expect(current.error).not.toBe('')
    vi.mocked(getAgentRequest).mockResolvedValue({ run, messages: [], steps: [] })
    await act(async () => {
      await current.send(current.pending!)
    })
    expect(submitAgentRun).toHaveBeenCalledTimes(1)
    expect(current.pending).toBeNull()
    expect(current.error).toBe('')
    expect(current.busy).toBe(false)
  })

  it('keeps the original request when lookup is unavailable and never resubmits automatically', async () => {
    sessionStorage.setItem(pendingAgentKey(userId), JSON.stringify(input))
    vi.mocked(getAgentRequest).mockRejectedValue(new APIError(503, 'agent_runtime_unavailable'))
    await render()
    expect(current.recovery).toBe('unavailable')
    expect(current.error).toBe('')
    expect(current.pending).toEqual(input)
    await act(async () => {
      await current.send(current.pending!)
    })
    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(current.pending).toEqual(input)
    expect(sessionStorage.getItem(pendingAgentKey(userId))).toBe(JSON.stringify(input))
  })

  it('clears the stale warning after a saved request is found on remount', async () => {
    sessionStorage.setItem(pendingAgentKey(userId), JSON.stringify(input))
    vi.mocked(getAgentRequest).mockResolvedValue({ run, messages: [], steps: [] })
    const onAccepted = await render()
    expect(onAccepted).toHaveBeenCalledWith(run)
    expect(current.pending).toBeNull()
    expect(current.error).toBe('')
    expect(current.ready).toBe(true)
    expect(submitAgentRun).not.toHaveBeenCalled()
  })

  it('keeps newer input and serializes rapid send clicks', async () => {
    await render()
    await act(async () => current.setText(input.text))
    const response = deferred<AgentRun>()
    vi.mocked(submitAgentRun).mockReturnValue(response.promise)
    let sending!: Promise<void>
    await act(async () => {
      sending = current.send(input)
      await current.send(input)
    })
    await act(async () => current.setText('较新的输入'))
    await act(async () => {
      response.resolve(run)
      await sending
    })
    expect(submitAgentRun).toHaveBeenCalledTimes(1)
    expect(current.text).toBe('较新的输入')
  })
})

it('does not restore or submit another canvas request, then restores the owning canvas', async () => {
  const canvasInput = {
    ...input,
    mediaOptions: {
      permissionMode: 'manual' as const,
      context: { canvasId: 'canvas-a', selectedNodeIds: [] },
    },
  }
  sessionStorage.setItem(pendingAgentKey(userId), JSON.stringify(canvasInput))
  const onAccepted = vi.fn<(run: AgentRun) => Promise<void>>(async () => {})
  await act(async () =>
    root.render(createElement(Harness, { onAccepted, canvasId: 'canvas-b', key: 'b' })),
  )
  expect(current.pending).toBeNull()
  expect(getAgentRequest).not.toHaveBeenCalled()
  await act(async () => {
    await current.send(canvasInput)
  })
  expect(submitAgentRun).not.toHaveBeenCalled()
  expect(current.error).toBe('对话不属于当前画布')
  expect(sessionStorage.getItem(pendingAgentKey(userId))).not.toBeNull()
  await act(async () =>
    root.render(createElement(Harness, { onAccepted, canvasId: 'canvas-a', key: 'a' })),
  )
  expect(current.pending).toEqual(canvasInput)
  expect(getAgentRequest).toHaveBeenCalledExactlyOnceWith(input.requestId, 'canvas-a')
  expect(sessionStorage.getItem(pendingAgentKey(userId))).toBeNull()
  expect(sessionStorage.getItem(pendingAgentKey(userId, 'canvas-a'))).toBe(
    JSON.stringify(canvasInput),
  )
})

it('submits an explicit resend once and preserves the independent composer draft', async () => {
  const accepted = await render()
  const refreshed = vi.fn<(run: AgentRun) => Promise<void>>(async () => {})
  vi.mocked(submitAgentRun).mockResolvedValue(run)
  await act(async () => current.setText('正在编辑的新需求'))
  await act(async () => {
    await Promise.all([current.send(input, refreshed), current.send(input, refreshed)])
  })
  expect(submitAgentRun).toHaveBeenCalledTimes(1)
  expect(submitAgentRun).toHaveBeenCalledWith(input)
  expect(refreshed).toHaveBeenCalledWith(run)
  expect(accepted).not.toHaveBeenCalled()
  expect(current.text).toBe('正在编辑的新需求')
  expect(current.pending).toBeNull()
})

it('keeps the draft and clears pending recovery when a tool definition is rejected locally', async () => {
  const accepted = await render()
  vi.mocked(submitAgentRun).mockRejectedValue(new APIError(422, 'agent_tool_schema_invalid'))
  await act(async () => current.setText(input.text))
  await act(async () => current.send(input))
  expect(current.errorCode).toBe('agent_tool_schema_invalid')
  expect(current.error).toContain('工具定义格式错误')
  expect(current.text).toBe(input.text)
  expect(current.pending).toBeNull()
  expect(current.recovery).toBeNull()
  expect(sessionStorage.getItem(pendingAgentKey(userId))).toBeNull()
  expect(accepted).not.toHaveBeenCalled()
})
