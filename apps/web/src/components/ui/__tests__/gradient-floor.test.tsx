// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GradientFloor } from '@/components/ui/gradient-floor'

let host: HTMLDivElement
let root: Root
let frames: Map<number, FrameRequestCallback>
let sequence: number
let reduced: boolean
let preferenceChanged: (() => void) | undefined

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  frames = new Map()
  sequence = 0
  reduced = false
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++sequence, callback)
    return sequence
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced
    },
    addEventListener: (_event: string, callback: () => void) => {
      preferenceChanged = callback
    },
    removeEventListener: () => {
      preferenceChanged = undefined
    },
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const floor = () => host.querySelector<HTMLElement>('[data-slot="gradient-floor"]')!
const render = async (active: boolean, palette: 'silver' | 'violet' = 'silver') => {
  await act(async () => root.render(<GradientFloor active={active} palette={palette} />))
}
const step = (time: number) => {
  const pending = [...frames.values()]
  frames.clear()
  pending.forEach((callback) => callback(time))
}

it('plays once per opening, fades out, and replays without remounting conversation content', async () => {
  await render(false)
  expect(frames.size).toBe(0)
  await render(true)
  step(0)
  step(500)
  expect(floor().hidden).toBe(false)
  expect(Number(floor().style.opacity)).toBeGreaterThan(0)
  expect(floor().getAttribute('aria-hidden')).toBe('true')
  await render(true, 'violet')
  step(2700)
  expect(floor().hidden).toBe(true)
  expect(frames.size).toBe(0)
  await render(false)
  await render(true)
  step(3000)
  step(3500)
  expect(floor().hidden).toBe(false)
  await render(false)
  expect(floor().hidden).toBe(true)
  expect(frames.size).toBe(0)
})

it('skips reduced motion and stops immediately when the preference changes', async () => {
  reduced = true
  await render(true)
  expect(floor().hidden).toBe(true)
  expect(frames.size).toBe(0)
  await render(false)
  reduced = false
  await render(true)
  step(0)
  step(500)
  reduced = true
  preferenceChanged?.()
  expect(floor().hidden).toBe(true)
  expect(frames.size).toBe(0)
})

it('cancels pending work when unmounted during the entrance', async () => {
  await render(true)
  expect(frames.size).toBe(1)
  await act(async () => root.render(null))
  expect(frames.size).toBe(0)
})
