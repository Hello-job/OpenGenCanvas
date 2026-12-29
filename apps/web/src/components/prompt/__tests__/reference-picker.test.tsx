// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ReferencePicker, type ReferenceChoice } from '@/components/prompt/reference-picker'

// Positioning and dismissal are exercised on the real route in the browser;
// these tests exercise the resource-selection keyboard contract without layout.
vi.mock('@opengencanvas/ui/components/ui/beui/popover', async () => {
  const { forwardRef } = await import('react')
  const Children = ({ children }: { children: React.ReactNode }) => <>{children}</>
  return {
    Root: Children,
    Portal: Children,
    Anchor: () => null,
    Content: forwardRef<
      HTMLDivElement,
      { children: React.ReactNode; onKeyDown: React.KeyboardEventHandler<HTMLDivElement> }
    >(function Content({ children, onKeyDown }, ref) {
      return (
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The harness preserves the real Radix dialog's bubbled keyboard handler; it is not a separate interactive control.
        <div ref={ref} role="dialog" tabIndex={-1} onKeyDown={onKeyDown}>
          {children}
        </div>
      )
    }),
  }
})

let host: HTMLDivElement
let root: Root
const select = vi.fn<(id: string) => void>()
const upload = vi.fn<() => void>()
const items: ReferenceChoice[] = [
  { id: 'unavailable', label: '旧图片', kind: 'image', referenced: false, issue: '已达到引用上限' },
  { id: 'front', label: '小猪正面.png', kind: 'image', referenced: false },
  { id: 'side', label: '侧面.png', kind: 'image', referenced: true },
]

function Harness({ picking = false } = {}) {
  const [query, setQuery] = useState('')
  return (
    <ReferencePicker
      open
      layout="composer"
      anchor={() => null}
      query={query}
      onQueryChange={setQuery}
      items={items}
      kinds={['image']}
      empty="没有匹配图片"
      onSelect={select}
      onClose={() => {}}
      onUpload={picking ? undefined : upload}
      limit={picking ? '图片 1/2' : undefined}
      selectionFooter={picking && <button type="button">完成</button>}
    />
  )
}

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.clearAllMocks()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  HTMLElement.prototype.scrollIntoView = vi.fn<() => void>()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<Harness />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function key(value: string) {
  await act(async () =>
    host
      .querySelector('input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })),
  )
}

it('lists canvas images directly and skips unavailable resources when choosing with Enter', async () => {
  expect(host.querySelectorAll('[role="option"]')).toHaveLength(4)
  await key('Enter')
  expect(select).toHaveBeenCalledExactlyOnceWith('front')
  expect(upload).not.toHaveBeenCalled()
})

it('filters by resource name while retaining the upload action', async () => {
  await act(async () => {
    const input = host.querySelector('input')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '小猪')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect([...host.querySelectorAll('[role="option"]')].map((row) => row.textContent)).toEqual([
    '小猪正面.png',
    '上传图片',
  ])
  await key('Enter')
  expect(select).toHaveBeenCalledExactlyOnceWith('front')
})

it('makes upload reachable by keyboard without selecting a resource or submitting a prompt', async () => {
  await key('End')
  await key('Enter')
  expect(upload).toHaveBeenCalledOnce()
  expect(select).not.toHaveBeenCalled()
})

it('keeps the live limit next to Done and leaves its Enter key to the button', async () => {
  await act(async () => root.render(<Harness picking />))
  const limit = host.querySelector('[aria-label="模型引用上限"]')!
  expect(limit.textContent).toBe('图片 1/2')
  const done = limit.parentElement!.querySelector('button')!
  expect(done.textContent).toBe('完成')
  await act(async () => {
    done.focus()
    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(select).not.toHaveBeenCalled()
})

it.each([{ isComposing: true }, { keyCode: 229 }])(
  'does not treat an IME confirmation as resource selection: %j',
  async (properties) => {
    await act(async () =>
      host
        .querySelector('input')!
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...properties }),
        ),
    )
    expect(select).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
  },
)
