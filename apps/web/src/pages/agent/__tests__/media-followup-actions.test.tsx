// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { MediaFollowupActions } from '@/pages/agent/components/media/media-followup-actions'
import { MediaFollowupContext } from '@/pages/agent/components/media/media-followup-context'
import type { MediaFollowupMode } from '@/pages/agent/utils/media-followup'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

it('binds the selected output ID without submitting generation and keeps stale actions disabled', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const select =
    vi.fn<(request: AgentMediaRequest, mode: MediaFollowupMode, index: number) => void>()
  const request = {
    id: 'second-output',
    status: 'approved',
    generationTaskId: 'task',
    generation: { status: 'succeeded' },
  } as AgentMediaRequest
  const render = (stale: boolean) =>
    root.render(
      <MediaFollowupContext.Provider value={{ disabled: false, select }}>
        <MediaFollowupActions request={request} index={2} stale={stale} />
      </MediaFollowupContext.Provider>,
    )
  try {
    await act(async () => render(false))
    await act(async () => host.querySelector<HTMLButtonElement>('button')!.click())
    const revise = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === '修改这张',
    )!
    await act(async () => revise.click())
    expect(select).toHaveBeenCalledExactlyOnceWith(request, 'revise', 2)
    await act(async () => render(true))
    expect(host.querySelector('button')!.disabled).toBe(true)
    expect(document.querySelector('[role="dialog"]:not([aria-hidden="true"])')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
