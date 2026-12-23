// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScriptTextCell } from '@/pages/canvas/components/nodes/script/text-cell'

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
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
const assets = [
  { id: crypto.randomUUID(), kind: 'character' as const, name: '小猫', description: '' },
  { id: crypto.randomUUID(), kind: 'scene' as const, name: '雨夜', description: '' },
]
it('completes an asset at the caret while retaining text after the caret, then commits once', async () => {
  const onCommit = vi.fn<(value: string) => void>()
  await act(async () =>
    root.render(
      <ScriptTextCell value="前景，后景" label="画面" assets={assets} onCommit={onCommit} />,
    ),
  )
  await act(async () =>
    host
      .querySelector('[role="textbox"]')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
  )
  const input = host.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      input,
      '前景@小，后景',
    )
    input.setSelectionRange(4, 4)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(document.querySelector('[role="listbox"]')?.textContent).toContain('@小猫')
  await act(async () =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  )
  expect(onCommit).not.toHaveBeenCalled()
  expect(input.value).toBe('前景@小猫，后景')
  await act(async () =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  )
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('前景@小猫，后景')
})
it('renders resolvable references as chips while quoted mentions remain plain text', async () => {
  const onAsset = vi.fn<(id: string) => void>()
  await act(async () =>
    root.render(
      <ScriptTextCell
        value={'@小猫说：“@雨夜”'}
        label="画面"
        assets={assets}
        onAsset={onAsset}
        disabled
      />,
    ),
  )
  const chip = host.querySelector<HTMLButtonElement>('button[aria-label="查看资产 小猫"]')!
  expect(chip).not.toBeNull()
  expect(host.querySelector('button[aria-label="查看资产 雨夜"]')).toBeNull()
  await act(async () => chip.click())
  expect(onAsset).toHaveBeenCalledExactlyOnceWith(assets[0].id)
  expect(host.querySelector('textarea')).toBeNull()
})

it('does not commit an unfinished composition on blur and commits the final composed value once', async () => {
  const onCommit = vi.fn<(value: string) => void>()
  await act(async () =>
    root.render(<ScriptTextCell value="原文" label="画面" onCommit={onCommit} />),
  )
  await act(async () =>
    host
      .querySelector('[role="textbox"]')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
  )
  const input = host.querySelector('textarea')!
  await act(async () =>
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })),
  )
  await act(async () => {
    input.value = '组合中'
    input.blur()
  })
  expect(onCommit).not.toHaveBeenCalled()
  await act(async () => {
    input.value = '最终中文'
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('最终中文')
})

it('retains an in-progress draft when write access is lost until the user discards it', async () => {
  const onCommit = vi.fn<(value: string) => void>()
  await act(async () =>
    root.render(<ScriptTextCell value="原文" label="画面" onCommit={onCommit} />),
  )
  await act(async () =>
    host
      .querySelector('[role="textbox"]')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
  )
  const input = host.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      input,
      '未保存草稿',
    )
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () =>
    root.render(<ScriptTextCell value="原文" label="画面" onCommit={onCommit} disabled />),
  )
  expect(host.querySelector('textarea')!.value).toBe('未保存草稿')
  expect(host.querySelector('textarea')!.readOnly).toBe(true)
  await act(async () => input.blur())
  expect(onCommit).not.toHaveBeenCalled()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('当前只读')
  await act(async () =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  )
  expect(host.querySelector('textarea')).toBeNull()
  expect(host.textContent).toContain('原文')
})
