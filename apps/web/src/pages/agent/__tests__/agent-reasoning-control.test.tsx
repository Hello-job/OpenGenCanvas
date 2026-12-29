// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AgentReasoningControl } from '@/pages/agent/components/composer/agent-reasoning-control'
import { reasoningSettings } from '@/pages/agent/utils/reasoning'
import type { AgentCatalog, AgentMediaOptions } from '@opengencanvas/client/types/agent'

const model: AgentCatalog['models'][number] = {
  id: 'fixture',
  name: '测试模型',
  revision: 'chat-v1:1',
  supportsImages: false,
  allowedReasoningEfforts: ['high', 'low'],
  reasoningEffort: 'low',
}
let host: HTMLDivElement
let root: Root
const changed = vi.fn<(value: AgentMediaOptions['reasoningEffort']) => void>()
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  changed.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
function Control({
  selected = model,
  initial,
  disabled = false,
  open = true,
}: {
  selected?: typeof model
  initial?: AgentMediaOptions['reasoningEffort']
  disabled?: boolean
  open?: boolean
}) {
  const [value, setValue] = useState(initial)
  return (
    <AgentReasoningControl
      settings={reasoningSettings(selected, value)}
      onChange={(next) => {
        changed(next)
        setValue(next)
      }}
      open={open}
      disabled={disabled}
    />
  )
}
it('uses verified ordered stops, supports keyboard and restores the administrator default', async () => {
  await act(async () => root.render(<Control />))
  const slider = document.querySelector('[role="slider"]')!
  expect(slider.getAttribute('aria-valuetext')).toBe('低')
  expect(slider.getAttribute('aria-valuemax')).toBe('2')
  expect(document.querySelector('[data-slot="reasoning-wave"]')).toBeNull()
  await act(async () =>
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })),
  )
  expect(changed).toHaveBeenLastCalledWith('high')
  expect(slider.getAttribute('aria-valuetext')).toBe('高')
  await act(async () =>
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })),
  )
  expect(changed).toHaveBeenLastCalledWith('provider-default')
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="重置思考强度"]')!.click(),
  )
  expect(changed).toHaveBeenLastCalledWith('low')
})
it('hides unsupported controls and lets a stale saved choice be corrected', async () => {
  const unsupported = {
    ...model,
    allowedReasoningEfforts: [],
    reasoningEffort: 'provider-default' as const,
  }
  await act(async () => root.render(<Control selected={unsupported} />))
  expect(host.querySelector('button')).toBeNull()
  await act(async () => root.render(<Control selected={unsupported} initial="high" key="stale" />))
  expect(document.querySelector('[aria-label="思考强度：已失效"]')).not.toBeNull()
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="重置思考强度"]')!.click(),
  )
  expect(changed).toHaveBeenLastCalledWith('provider-default')
})
it('locks the choice while a request is in flight', async () => {
  await act(async () => root.render(<Control disabled />))
  const slider = document.querySelector('[role="slider"]')!
  expect(slider.getAttribute('aria-disabled')).toBe('true')
  await act(async () =>
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })),
  )
  expect(changed).not.toHaveBeenCalled()
})

it('shows the particle flow only at the highest published level and removes it on step down', async () => {
  const selected: typeof model = { ...model, allowedReasoningEfforts: ['max', 'high', 'low'] }
  await act(async () => root.render(<Control selected={selected} initial="high" />))
  const slider = host.querySelector<HTMLElement>('[role="slider"]')!
  slider.focus()
  const particles = () => host.querySelector('canvas[data-slot="reasoning-wave"]')
  const fill = host.querySelector<HTMLElement>('[data-slot="range-slider-fill"]')!
  const handle = slider.querySelector('[data-slot="range-slider-handle"]')
  expect(handle).not.toBeNull()
  expect(particles()).toBeNull()
  for (const key of ['End', 'ArrowLeft']) {
    await act(async () =>
      slider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })),
    )
    expect(!!particles()).toBe(key === 'End')
    expect(host.querySelector('[data-slot="range-slider-fill"]')).toBe(fill)
    expect(fill.style.width).toBe('')
    expect(slider.querySelector('[data-slot="range-slider-handle"]')).toBe(handle)
    expect(document.activeElement).toBe(slider)
  }
  expect(changed.mock.calls).toEqual([['max'], ['high']])
})

it('keeps the selected energy level while closed without inventing stops or changing the saved default', async () => {
  await act(async () => root.render(<Control />))
  const slider = document.querySelector('[role="slider"]')!
  await act(async () =>
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })),
  )
  expect(changed).toHaveBeenLastCalledWith('high')
  expect(slider.getAttribute('aria-valuemax')).toBe('2')
  expect(document.querySelector('[data-slot="reasoning-wave"]')?.getAttribute('aria-hidden')).toBe(
    'true',
  )
  await act(async () => root.render(<Control open={false} />))
  expect(host.querySelector('[aria-label="思考强度：高"]')).not.toBeNull()
  expect(changed).toHaveBeenCalledTimes(1)
  await act(async () => root.render(<Control />))
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="重置思考强度"]')!.click(),
  )
  expect(changed).toHaveBeenLastCalledWith('low')
  expect(document.querySelector('[role="slider"]')!.getAttribute('aria-valuetext')).toBe('低')
  expect(document.querySelector('[data-slot="reasoning-wave"]')).toBeNull()
})
