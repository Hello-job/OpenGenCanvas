// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { useCanvasPreview } from '@/pages/workbench/hooks/use-canvas-preview'
import { loadCanvas } from '@/pages/canvas/services/canvases'
import type { CanvasSummary, SavedCanvas } from '@/types/canvas'

vi.mock('@/pages/canvas/services/canvases', () => ({ loadCanvas: vi.fn<typeof loadCanvas>() }))
const canvas: CanvasSummary = {
  scopeId: 'personal:user',
  canEdit: true,
  id: '5baa244f-1838-4c3a-a542-09795c1ca749',
  name: '分镜',
  revision: 1,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
}
const document: SavedCanvas = {
  canvas,
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
}

function Probe({
  userId = 'owner',
  revision = 1,
  visible = false,
}: {
  userId?: string
  revision?: number
  visible?: boolean
}) {
  const query = useCanvasPreview(userId, { ...canvas, revision }, visible)
  return (
    <span>
      {query.status}:{query.data?.empty ? 'empty' : ''}
    </span>
  )
}

afterEach(() => vi.resetAllMocks())

it('defers reads until visible, separates accounts and revisions, and passes cancellation', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.mocked(loadCanvas).mockResolvedValue(document)
  const client = new QueryClient()
  const host = globalThis.document.createElement('div')
  const root = createRoot(host)
  async function render(props: Parameters<typeof Probe>[0]) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe {...props} />
        </QueryClientProvider>,
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
  try {
    await render({})
    expect(loadCanvas).not.toHaveBeenCalled()
    await render({ visible: true })
    await vi.waitFor(() => expect(loadCanvas).toHaveBeenCalledTimes(1))
    expect(loadCanvas).toHaveBeenLastCalledWith(canvas.id, expect.any(AbortSignal))
    await render({ visible: true })
    expect(loadCanvas).toHaveBeenCalledTimes(1)
    await render({ visible: true, revision: 2 })
    expect(loadCanvas).toHaveBeenCalledTimes(2)
    await render({ visible: true, revision: 2, userId: 'other-owner' })
    expect(loadCanvas).toHaveBeenCalledTimes(3)
    expect(client.getQueryCache().getAll()).toHaveLength(3)
  } finally {
    await act(async () => root.unmount())
    client.clear()
  }
})

it('surfaces an unavailable preview without retrying or supplying an empty success', async () => {
  vi.mocked(loadCanvas).mockRejectedValue(new Error('没有权限执行此操作'))
  const client = new QueryClient()
  const host = globalThis.document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe visible />
        </QueryClientProvider>,
      )
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(host.textContent).toBe('error:')
    expect(loadCanvas).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    client.clear()
  }
})
