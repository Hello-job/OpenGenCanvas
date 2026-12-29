// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConfirmationProvider } from '@opengencanvas/ui/components/ui/confirmation-provider'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { expect, it, vi } from 'vitest'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { MediaBatchCard } from '@/pages/agent/components/media/media-batch-card'
import { agentFeed } from '@/pages/agent/utils/feed'
import type {
  AgentMediaRequest,
  AgentCanvasOperation,
  AgentRunDetail,
} from '@opengencanvas/client/types/agent'

const requests = Array.from({ length: 4 }, (_, index) => ({
  id: `request-${index}`,
  runId: 'run',
  sessionId: 'session',
  stepId: 42,
  canvasId: 'canvas',
  canvasNodeId: `node-${index}`,
  kind: 'image',
  prompt: `商品图 ${index + 1}`,
  modelName: '图片模型',
  parameters: { ratio: '16:9' },
  permissionMode: 'manual',
  status: 'pending',
  revision: 1,
})) as unknown as AgentMediaRequest[]

it('groups four proposals into one complete approval, including repeated clicks and failed submission', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient()
  let reject!: (error: Error) => void
  const approveBatch = vi.fn<() => Promise<void>>(
    () =>
      new Promise((_, fail) => {
        reject = fail
      }),
  )
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <CanvasAgentBridgeContext.Provider
            value={{
              approveBatch,
              approve: vi.fn<() => Promise<void>>(),
              decideOperation: vi.fn<() => Promise<void>>(),
            }}
          >
            <ToastProvider>
              <ConfirmationProvider>
                <MediaBatchCard
                  requests={requests}
                  userId="user"
                  stale={false}
                  preparation={{ status: 'applied' } as AgentCanvasOperation}
                />
              </ConfirmationProvider>
            </ToastProvider>
          </CanvasAgentBridgeContext.Provider>
        </QueryClientProvider>,
      ),
    )
    const approvals = [...host.querySelectorAll('button')].filter(
      (button) => button.textContent === '确认生成',
    )
    expect(approvals).toHaveLength(1)
    expect(host.textContent).toContain('生成 4 张图片？')
    for (const request of requests) expect(host.textContent).not.toContain(request.prompt)
    await act(async () => {
      approvals[0].click()
      approvals[0].click()
    })
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(approveBatch).toHaveBeenCalledExactlyOnceWith(requests, true)
    await act(async () => reject(new Error('画布版本已变化')))
    expect(document.body.textContent).toContain('画布版本已变化')
    expect(host.textContent).not.toContain('图片已生成')
    expect(approveBatch).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    client.clear()
  }
})

it('keeps every request from a shared step instead of overwriting three in the feed', () => {
  const detail = {
    run: { id: 'run', status: 'waiting_approval' },
    steps: [{ id: 42, kind: 'tool', name: 'ogc_create_media_batch', outcome: 'pending' }],
    messages: [],
    interactions: [],
  } as unknown as AgentRunDetail
  const feed = agentFeed(detail, requests, [])
  expect(feed).toHaveLength(1)
  expect(feed[0].kind).toBe('message')
  expect(feed[0]).toMatchObject({ kind: 'message', item: { mediaBatch: requests } })
})
