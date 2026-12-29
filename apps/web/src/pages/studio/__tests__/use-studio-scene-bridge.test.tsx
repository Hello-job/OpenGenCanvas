// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useStudioSceneBridge } from '@/pages/studio/hooks/use-studio-scene-bridge'
import { createStudioSession } from '@/pages/studio/store/studio-session'
import { emptyStudioDocument, studioEntity } from '@/pages/studio/scene/document'
import { respondStudioScene } from '@/pages/studio/services/studios'
import type { StudioPersistence } from '@/pages/studio/services/persistence'
import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

vi.mock('@/pages/studio/services/studios', () => ({
  respondStudioScene: vi.fn<typeof respondStudioScene>(),
}))
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('waits for drag/save, retries the same read receipt and stops after cancellation', async () => {
  vi.useFakeTimers()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const session = createStudioSession(crypto.randomUUID()),
    camera = studioEntity('camera')
  const doc = emptyStudioDocument()
  doc.entities = [camera]
  session.hydrate(
    {
      id: session.store.getState().projectId,
      name: 'Scene',
      revision: 1,
      createdAt: '',
      updatedAt: '',
      document: doc,
    },
    [],
  )
  session.store.setState({ editing: true, selectedId: camera.id, tree: [{ ...camera, depth: 0 }] })
  const flush = vi.fn<() => Promise<void>>().mockImplementation(async () => {
    session.store.setState({ revision: 2, acknowledged: session.store.getState().sequence })
  })
  const persistence = { flush } as unknown as StudioPersistence
  const runtime = {
    current: {
      readEditorObjects: () => [{ ...camera, position: [9, 3, 6], depth: 0 }],
    } as unknown as StudioRuntime,
  }
  const refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    error = vi.fn<(message: string) => void>()
  const turn = {
    run: {
      id: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      status: 'waiting_external',
      waitingReason: 'studio_scene',
    },
    steps: [{ id: 7, name: 'studio_read_scene', status: 'sending' }],
  } as AgentRunDetail
  const root = createRoot(document.createElement('div'))
  function Probe({ active }: { active: boolean }) {
    useStudioSceneBridge(session, persistence, runtime, active ? turn : undefined, refresh, error)
    return null
  }
  try {
    await act(async () => {
      root.render(<Probe active />)
    })
    expect(flush).not.toHaveBeenCalled()
    session.edit((value) => {
      value.entities[0].position = [9, 3, 6]
      return value
    })
    session.store.setState({ editing: false })
    vi.mocked(respondStudioScene)
      .mockRejectedValueOnce(new Error('lost acknowledgement'))
      .mockResolvedValue(undefined)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(flush).toHaveBeenCalledOnce()
    const input = vi.mocked(respondStudioScene).mock.calls[0][2]
    expect(input.projectRevision).toBe(2)
    expect(input.context.objects[0].position).toEqual([9, 3, 6])
    session.store.setState({ time: 3 })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(vi.mocked(respondStudioScene).mock.calls[1][2]).toBe(input)
    expect(refresh).toHaveBeenCalledOnce()
    await act(async () => {
      root.render(<Probe active={false} />)
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(respondStudioScene).toHaveBeenCalledTimes(2)
  } finally {
    await act(async () => {
      root.unmount()
    })
  }
})
