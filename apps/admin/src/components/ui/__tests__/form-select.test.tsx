// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FormSelect } from '@/components/ui/form-select'

let host: HTMLDivElement
let root: Root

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
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const options = [
  <option key="local" value="local">
    本地
  </option>,
  <option key="oss" value="oss">
    阿里云 OSS
  </option>,
  <option key="cos" value="cos" disabled>
    腾讯云 COS
  </option>,
]

it('renders the selected label during SSR and opens on that option from the keyboard', async () => {
  const change = vi.fn<(value: string) => void>()
  const control = (
    <FormSelect
      aria-label="存储方式"
      name="provider"
      value="oss"
      onValueChange={change}
      renderOptionIcon={(value) => <img src={`/provider-icons/${value}.svg`} alt="" />}
    >
      {options}
    </FormSelect>
  )
  expect(renderToString(control)).toContain('阿里云 OSS')
  await act(async () => root.render(control))
  const trigger = host.querySelector<HTMLButtonElement>('button')!
  expect(trigger.querySelector('img')?.getAttribute('src')).toBe('/provider-icons/oss.svg')
  expect(host.querySelector('select img')).toBeNull()
  await act(async () => {
    trigger.focus()
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  })
  expect(document.activeElement?.textContent).toContain('阿里云 OSS')
  expect(document.querySelector('[data-listbox-id="oss"] img')?.getAttribute('src')).toBe(
    '/provider-icons/oss.svg',
  )
  expect(document.querySelector<HTMLButtonElement>('[data-listbox-id="cos"]')?.disabled).toBe(true)
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[data-listbox-id="local"]')!.click(),
  )
  expect(change).toHaveBeenCalledExactlyOnceWith('local')
  expect(document.activeElement).toBe(trigger)
})

it('keeps native required validation and focuses the visible control on an error', async () => {
  await act(async () =>
    root.render(
      <form>
        <FormSelect aria-label="提取模型" name="model" value="" required onValueChange={() => {}}>
          <option value="">选择模型</option>
          <option value="model-1">模型 1</option>
        </FormSelect>
      </form>,
    ),
  )
  await act(async () => {
    expect(host.querySelector('form')!.checkValidity()).toBe(false)
  })
  const trigger = host.querySelector('button')!
  expect(document.activeElement).toBe(trigger)
  expect(trigger.getAttribute('aria-invalid')).toBe('true')
  expect(document.getElementById(trigger.getAttribute('aria-describedby')!)?.textContent).toBe(
    '请选择提取模型',
  )
})

it('retains fieldset disabling and blocks an already open option while saving', async () => {
  const change = vi.fn<(value: string) => void>()
  const render = (busy: boolean) => (
    <form>
      <fieldset disabled={busy}>
        <FormSelect aria-label="存储方式" name="provider" value="oss" onValueChange={change}>
          {options}
        </FormSelect>
      </fieldset>
    </form>
  )
  await act(async () => root.render(render(false)))
  expect(new FormData(host.querySelector('form')!).get('provider')).toBe('oss')
  await act(async () => host.querySelector<HTMLButtonElement>('button')!.click())
  await act(async () => root.render(render(true)))
  expect(host.querySelector('button')!.matches(':disabled')).toBe(true)
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[data-listbox-id="local"]')!.click(),
  )
  expect(change).not.toHaveBeenCalled()
  expect(new FormData(host.querySelector('form')!).has('provider')).toBe(false)
})
