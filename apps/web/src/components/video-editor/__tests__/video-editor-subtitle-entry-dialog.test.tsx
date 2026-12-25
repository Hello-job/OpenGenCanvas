// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SubtitleEntryDialog } from '../components/subtitles/subtitle-entry-dialog'

let host: HTMLDivElement
let root: Root
const create = vi.fn<(text: string) => void>()
function Harness({ disabled = false }) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        +
      </button>
      <SubtitleEntryDialog
        open={open}
        onOpenChange={setOpen}
        disabled={disabled}
        onCreate={create}
      />
    </>
  )
}
const fields = () => [...document.querySelectorAll('textarea')]
const submit = () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!
async function type(index: number, text: string) {
  const field = fields()[index]
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function press(key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  })
  await act(async () => {
    fields()[0].dispatchEvent(event)
  })
  return event.defaultPrevented
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  create.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('focuses the subtitle field and submits only a valid Enter outside IME composition', async () => {
  await act(async () => root.render(<Harness />))
  const field = fields()[0]
  expect(document.activeElement).toBe(field)
  expect(field.getAttribute('aria-label')).toBeTruthy()
  expect(field.placeholder).toBeTruthy()
  await type(0, '   ')
  expect(await press('Enter')).toBe(true)
  await type(0, '字'.repeat(1001))
  await press('Enter')
  await type(0, '你好')
  expect(await press('Enter', { isComposing: true })).toBe(false)
  expect(await press('Enter', { keyCode: 229 })).toBe(false)
  expect(await press('Enter', { shiftKey: true })).toBe(false)
  expect(create).not.toHaveBeenCalled()
  await type(0, '你好\nHello')
  expect(await press('Enter')).toBe(true)
  expect(create.mock.calls).toEqual([['你好\nHello']])
  expect(fields()).toHaveLength(0)
})

it('discards a draft using the dialog close button or Escape', async () => {
  await act(async () => root.render(<Harness />))
  await type(0, 'draft')
  const close = document.querySelector<HTMLButtonElement>('[role="dialog"] > button')!
  expect(close.textContent?.trim()).toBeTruthy()
  await act(async () => close.click())
  expect(fields()).toHaveLength(0)
  await act(async () => host.querySelector('button')!.click())
  expect(fields()[0].value).toBe('')
  await type(0, 'another draft')
  await press('Escape', { isComposing: true })
  expect(fields()[0].value).toBe('another draft')
  await press('Escape')
  expect(fields()).toHaveLength(0)
  expect(create).not.toHaveBeenCalled()
})

it('accepts manual multiline text, closes without an overlay and starts fresh on reopen', async () => {
  await act(async () => root.render(<Harness />))
  expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull()
  expect(fields()).toHaveLength(1)
  expect(fields()[0].hasAttribute('lang')).toBe(false)
  expect(fields()[0].dir).toBe('auto')
  await type(0, '   ')
  expect(submit().disabled).toBe(true)
  await type(0, 'First\nSecond')
  await act(async () => submit().click())
  expect(create.mock.calls).toEqual([['First\nSecond']])
  expect(fields()).toHaveLength(0)
  await act(async () => host.querySelector('button')!.click())
  expect(fields()[0].value).toBe('')
})

it('counts newlines toward the subtitle character limit', async () => {
  await act(async () => root.render(<Harness />))
  const text = `${'字'.repeat(998)}\nا`
  await type(0, `${text}ب`)
  expect(submit().disabled).toBe(true)
  expect(document.querySelector('[role="alert"]')?.id).toBe(
    fields()[0].getAttribute('aria-describedby'),
  )
  await type(0, text)
  expect(document.querySelector('[role="alert"]')).toBeNull()
  await act(async () => submit().click())
  expect(create.mock.calls).toEqual([[text]])
})

it('retains oversized single-language input for correction and cancels without creating', async () => {
  await act(async () => root.render(<Harness />))
  const text = 'x'.repeat(1001)
  await type(0, text)
  expect(fields()[0].value).toBe(text)
  expect(submit().disabled).toBe(true)
  await type(0, 'valid draft')
  expect(submit().disabled).toBe(false)
  await act(async () =>
    document.querySelector<HTMLButtonElement>('form button[type="button"]')!.click(),
  )
  expect(create).not.toHaveBeenCalled()
  expect(fields()).toHaveLength(0)
})

it('allows dismissal when editing is disabled', async () => {
  await act(async () => root.render(<Harness disabled />))
  expect(fields()[0].disabled).toBe(true)
  expect(submit().disabled).toBe(true)
  await act(async () => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    )
  })
  expect(fields()).toHaveLength(0)
  expect(create).not.toHaveBeenCalled()
})
