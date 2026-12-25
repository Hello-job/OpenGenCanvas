// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GradeSlider } from '../components/color/grade-slider'

const preview = vi.fn<(value: number | null) => void>()
const commit = vi.fn<(value: number) => void>()
let root: Root
let host: HTMLDivElement
const slider = () => host.querySelector<HTMLElement>('[role="slider"]')!
const input = () => host.querySelector('input')!

function Harness({ disabled = false, min = -100 }) {
  const [value, setValue] = useState(20)
  return (
    <GradeSlider
      label="X"
      name="Channel X"
      value={value}
      min={min}
      disabled={disabled}
      gradient="linear-gradient(red, blue)"
      onPreview={preview}
      onCommit={(next) => {
        commit(next)
        setValue(next)
      }}
    />
  )
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<Harness />))
  vi.spyOn(slider().parentElement!, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 200, 24),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function pointer(type: string, x: number) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    button: 0,
  })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  await act(async () => {
    slider().dispatchEvent(event)
  })
}
async function key(key: string, target: HTMLElement = slider()) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}
async function type(text: string) {
  await act(async () => {
    input().focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('cancels the captured drag on Escape after focus moves to the number input', async () => {
  await pointer('pointerdown', 130)
  await pointer('pointermove', 145)
  await act(async () => input().focus())
  await key('Escape', input())
  expect(preview).toHaveBeenLastCalledWith(null)

  await pointer('pointermove', 155)
  await pointer('pointerup', 170)
  expect(preview).toHaveBeenLastCalledWith(null)
  expect(commit).not.toHaveBeenCalled()
})

it('previews a signed drag, then commits only its release value', async () => {
  expect(slider().getAttribute('aria-label')).toBe('Channel X')
  const bubble = host.querySelector('[data-slot="bubble-slider-value"]')!
  expect(bubble.textContent).toBe('')
  await pointer('pointerdown', 50)
  await pointer('pointermove', 85)
  expect(preview).toHaveBeenLastCalledWith(-15)
  expect(input().value).toBe('-15')
  expect(bubble.textContent).toBe(input().value)
  expect(commit).not.toHaveBeenCalled()
  await pointer('pointerup', 90)
  expect(commit.mock.calls).toEqual([[-10]])
  expect(preview).toHaveBeenLastCalledWith(null)
  expect(slider().getAttribute('aria-valuenow')).toBe('-10')
})
it.each(['pointercancel', 'lostpointercapture', 'Escape'])(
  'discards a drag on %s and permits the next gesture',
  async (cancel) => {
    await pointer('pointerdown', 0)
    if (cancel === 'Escape') await key('Escape')
    else await pointer(cancel, 0)
    await pointer('pointermove', 190)
    await pointer('pointerup', 200)
    expect(commit).not.toHaveBeenCalled()
    expect(preview).toHaveBeenLastCalledWith(null)
    expect(input().value).toBe('20')
    await pointer('pointerdown', 120)
    await pointer('pointerup', 140)
    expect(commit.mock.calls).toEqual([[40]])
  },
)
it('previews bounded integers, commits once via Enter or blur, and restores incomplete or cancelled input', async () => {
  await type('-24.7')
  expect(preview).toHaveBeenLastCalledWith(-25)
  expect(commit).not.toHaveBeenCalled()
  await key('Enter', input())
  expect(input().value).toBe('-25')
  await type('140')
  expect(preview).toHaveBeenLastCalledWith(100)
  await act(async () => input().blur())
  await type('')
  await act(async () => input().blur())
  await type('12')
  await key('Escape', input())
  await act(async () => input().blur())
  expect(commit.mock.calls).toEqual([[-25], [100]])
  expect(preview).toHaveBeenLastCalledWith(null)
  expect(input().value).toBe('100')
})
it('supports keyboard steps, unsigned endpoints and double-click reset', async () => {
  await act(async () => root.render(<Harness min={0} />))
  await key('ArrowRight')
  await key('Home')
  await key('End')
  await act(async () => {
    slider().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
  expect(commit.mock.calls).toEqual([[21], [0], [100], [0]])
  expect(preview).toHaveBeenLastCalledWith(null)
})
it('disables keyboard, pointer, numeric input and reset', async () => {
  await act(async () => root.render(<Harness disabled />))
  expect(input().disabled).toBe(true)
  expect(slider().tabIndex).toBe(-1)
  await key('End')
  await pointer('pointerdown', 20)
  await pointer('pointerup', 30)
  await act(async () => {
    slider().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
  expect(commit).not.toHaveBeenCalled()
  expect(preview).not.toHaveBeenCalled()
})
