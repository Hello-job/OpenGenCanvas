// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type * as Motion from 'motion/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ImageGeneration } from '@/components/ui/beui/image-generation'

const reducedMotion = vi.hoisted(() => ({ value: false }))
vi.mock('motion/react', async (original) => ({
  ...(await original<typeof Motion>()),
  useReducedMotion: () => reducedMotion.value,
}))
let root: Root
let host: HTMLDivElement
let hidden: boolean
let intersect: IntersectionObserverCallback
const cancelFrame = vi.fn<typeof cancelAnimationFrame>()
const requestFrame = vi.fn<typeof requestAnimationFrame>()
const disconnect = vi.fn<() => void>()

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  reducedMotion.value = false
  hidden = false
  vi.clearAllMocks()
  requestFrame.mockReturnValue(1)
  vi.stubGlobal('requestAnimationFrame', requestFrame)
  vi.stubGlobal('cancelAnimationFrame', cancelFrame)
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const context = {
    clearRect: vi.fn<() => void>(),
    setTransform: vi.fn<() => void>(),
    beginPath: vi.fn<() => void>(),
    arc: vi.fn<() => void>(),
    fill: vi.fn<() => void>(),
  } as unknown as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === '2d' ? context : null) as HTMLCanvasElement['getContext'])
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const draws = () => requestFrame.mock.calls.filter(([callback]) => callback.name === 'draw').length

it('draws a static media field when reduced motion is requested', async () => {
  reducedMotion.value = true
  await act(async () => root.render(createElement(ImageGeneration)))
  expect(host.querySelector('canvas')).not.toBeNull()
  expect(host.querySelector('[aria-busy="true"]')).not.toBeNull()
  expect(draws()).toBe(0)
})

it('pauses offscreen and background work, resumes when visible, and releases observers', async () => {
  await act(async () => root.render(createElement(ImageGeneration)))
  expect(draws()).toBeGreaterThan(0)
  const start = draws()
  intersect([{ isIntersecting: false }] as IntersectionObserverEntry[], {} as IntersectionObserver)
  expect(cancelFrame).toHaveBeenCalled()
  expect(draws()).toBe(start)
  hidden = true
  intersect([{ isIntersecting: true }] as IntersectionObserverEntry[], {} as IntersectionObserver)
  expect(draws()).toBe(start)
  hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  expect(draws()).toBe(start + 1)
  await act(async () => root.render(null))
  expect(disconnect).toHaveBeenCalled()
})
