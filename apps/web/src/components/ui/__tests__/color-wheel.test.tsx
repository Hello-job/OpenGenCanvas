// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ColorWheel } from '@/components/ui/color-wheel'

let host: HTMLDivElement
let root: Root
let reduced: boolean
let listeners: Set<() => void>
const onChange = vi.fn<(color: string) => void>()

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  reduced = false
  listeners = new Set()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('reduced-motion') && reduced
    },
    addEventListener: (_event: string, listener: () => void) => {
      listeners.add(listener)
    },
    removeEventListener: (_event: string, listener: () => void) => {
      listeners.delete(listener)
    },
    addListener: () => {},
    removeListener: () => {},
  }))
  onChange.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function render(value = '#ffffff', disabled = false) {
  await act(async () =>
    root.render(<ColorWheel value={value} disabled={disabled} onChange={onChange} />),
  )
  const wheel = host.querySelector<HTMLDivElement>('[data-slot="color-wheel"]')!
  vi.spyOn(wheel, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 224,
    height: 224,
    right: 224,
    bottom: 224,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })
  wheel.setPointerCapture = vi.fn<(pointerId: number) => void>()
  return wheel
}

async function pointer(wheel: HTMLElement, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperties(event, {
    pointerType: { value: 'mouse' },
    isPrimary: { value: true },
    pointerId: { value: 1 },
  })
  await act(async () => wheel.dispatchEvent(event))
}

it('selects the original controlled color only after matching pointer down/up, and cancels drags', async () => {
  const wheel = await render()
  await pointer(wheel, 'pointerdown', 139, 66)
  await pointer(wheel, 'pointerup', 112, 112)
  expect(onChange).not.toHaveBeenCalled()
  await pointer(wheel, 'pointerdown', 139, 66)
  await pointer(wheel, 'pointerup', 139, 66)
  expect(onChange).toHaveBeenCalledExactlyOnceWith('#ff7850')
  expect(host.querySelector('button[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('白色')
  await render('#ff7850')
  expect(host.querySelector('button[aria-pressed="true"]')?.getAttribute('aria-label')).toBe(
    '珊瑚色',
  )
})

it('keeps keyboard focus navigation and native activation without selecting on arrow movement', async () => {
  const wheel = await render()
  const buttons = [...wheel.querySelectorAll('button')]
  await act(async () => buttons.at(-1)!.focus())
  await act(async () =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
      }),
    ),
  )
  expect(document.activeElement).toBe(buttons[0])
  expect(onChange).not.toHaveBeenCalled()
  await act(async () => buttons[0].click())
  expect(onChange).toHaveBeenCalledExactlyOnceWith('#5f2d24')
})

it('drops an in-flight press when disabled and suppresses transforms on media preference changes', async () => {
  let wheel = await render()
  await pointer(wheel, 'pointermove', 139, 66)
  expect(host.querySelector<HTMLElement>('[data-lit]')!.style.scale).toBe('1.38')
  await act(async () => {
    reduced = true
    listeners.forEach((listener) => listener())
  })
  expect(host.querySelector<HTMLElement>('[data-lit]')!.style.scale).toBe('1')
  await pointer(wheel, 'pointerdown', 139, 66)
  wheel = await render('#ffffff', true)
  expect([...wheel.querySelectorAll('button')].every((button) => button.disabled)).toBe(true)
  wheel = await render()
  await pointer(wheel, 'pointerup', 139, 66)
  expect(onChange).not.toHaveBeenCalled()
})
