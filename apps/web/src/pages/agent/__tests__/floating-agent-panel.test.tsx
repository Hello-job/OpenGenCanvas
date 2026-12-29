// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, useInfiniteQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FloatingAgentPanel } from '@/components/agent/floating-agent-panel'
import { AgentHistoryPopover } from '@/pages/agent/components/workspace/agent-history-popover'
import type { AgentSession } from '@opengencanvas/client/types/agent'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'

let host: HTMLDivElement
let root: Root
const queryClient = new QueryClient()

function HistoryFixture() {
  const sessions: (AgentSession & { title: string })[] = []
  const history = useInfiniteQuery(
    {
      queryKey: ['history-dismissal'],
      queryFn: async (_context: { pageParam: string }) => ({ sessions }),
      initialData: { pages: [{ sessions }], pageParams: [''] },
      initialPageParam: '',
      getNextPageParam: () => undefined,
      select: (data) => ({ ...data }),
      staleTime: Infinity,
    },
    queryClient,
  )
  return <AgentHistoryPopover history={history} disabled={false} onSelect={async () => true} />
}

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
  queryClient.clear()
  vi.unstubAllGlobals()
})

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
    )
    if (element instanceof HTMLButtonElement) element.focus()
    element.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, cancelable: true }))
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  await settle()
}

async function render() {
  await act(async () =>
    root.render(
      <>
        <div data-outside="canvas" />
        <FloatingAgentPanel open onClose={vi.fn<() => void>()} id="agent" label="Agent 创作">
          <div data-outside="panel" />
          <div
            role="presentation"
            data-outside="blocked"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          />
          <Popover.Root>
            <Popover.Trigger>历史对话</Popover.Trigger>
            <Popover.Portal>
              <Popover.Content aria-label="历史对话" onOpenAutoFocus={(e) => e.preventDefault()}>
                <h2>历史对话</h2>
                <Popover.Root>
                  <Popover.Trigger>子菜单</Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content aria-label="子菜单">
                      <button type="button">菜单操作</button>
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <Select defaultValue="first">
            <SelectTrigger aria-label="测试选择">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="first">第一项</SelectItem>
              <SelectItem value="second">第二项</SelectItem>
            </SelectContent>
          </Select>
        </FloatingAgentPanel>
      </>,
    ),
  )
  await settle()
}

const trigger = () => document.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!
const history = () =>
  document.querySelector('[role="dialog"] h2')?.closest('[role="dialog"]') ?? null
const select = () => document.querySelector<HTMLButtonElement>('[aria-label="测试选择"]')!

it('dismisses on the first click outside history after an internal click, in the panel or canvas', async () => {
  await render()
  for (const target of ['panel', 'canvas']) {
    await click(trigger())
    expect(history()).not.toBeNull()
    await click(history()!.querySelector('h2')!)
    expect(history()).not.toBeNull()
    await click(document.querySelector(`[data-outside="${target}"]`)!)
    expect(history()).toBeNull()
    expect(document.querySelector('[data-agent-panel]')).not.toBeNull()
  }
})

it('closes selects outside, by trigger, on selection and Escape without leaving hidden layers', async () => {
  await render()
  expect(select().textContent).toBe('第一项')
  await click(select())
  await click(document.querySelector('[data-outside="panel"]')!)
  expect(select().getAttribute('aria-expanded')).toBe('false')
  await click(select())
  await click(document.querySelector('[data-outside="blocked"]')!)
  expect(select().getAttribute('aria-expanded')).toBe('false')
  await click(select())
  await click(select())
  expect(select().getAttribute('aria-expanded')).toBe('false')
  await click(select())
  await click(document.querySelector('[data-listbox-id="second"]')!)
  expect(select().getAttribute('aria-expanded')).toBe('false')
  expect(select().textContent).toBe('第二项')
  await click(trigger())
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  await settle()
  expect(history()).toBeNull()
  expect(document.querySelector('[data-agent-panel]')).not.toBeNull()
  await click(select())
  expect(select().getAttribute('aria-expanded')).toBe('true')
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  await settle()
  expect(select().getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(select())
}, 10000)

it('dismisses real Agent history outside even when the target stops pointer propagation', async () => {
  await act(async () =>
    root.render(
      <>
        <HistoryFixture />
        <div
          role="presentation"
          data-outside="blocked"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        />
      </>,
    ),
  )
  await settle()
  const historyTrigger = document.querySelector<HTMLButtonElement>('[aria-label="历史对话"]')!
  await click(historyTrigger)
  await click(history()!.querySelector('h2')!)
  expect(history()).not.toBeNull()
  await click(document.querySelector('[data-outside="blocked"]')!)
  expect(history()).toBeNull()
  await click(historyTrigger)
  await click(historyTrigger)
  expect(history()).toBeNull()
})

it('keeps the parent open while interacting with a portaled child and closes only the child on Escape', async () => {
  await render()
  await click(trigger())
  await click(history()!.querySelector('button')!)
  const child = document.querySelector('[role="dialog"][aria-label="子菜单"]')!
  await click(child.querySelector('button')!)
  expect(history()).not.toBeNull()
  expect(document.querySelector('[role="dialog"][aria-label="子菜单"]')).not.toBeNull()
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  await settle()
  expect(document.querySelector('[role="dialog"][aria-label="子菜单"]')).toBeNull()
  expect(history()).not.toBeNull()
})

it('keeps a parent popover open after selecting or dismissing a nested Select', async () => {
  await act(async () =>
    root.render(
      <Popover.Root defaultOpen>
        <Popover.Trigger>素材</Popover.Trigger>
        <Popover.Portal>
          <Popover.Content aria-label="素材库">
            <Select defaultValue="first">
              <SelectTrigger aria-label="测试选择">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="first">图片</SelectItem>
                <SelectItem value="second">视频</SelectItem>
              </SelectContent>
            </Select>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>,
    ),
  )
  await settle()
  await click(select())
  await click(document.querySelector('[data-listbox-id="second"]')!)
  expect(document.querySelector('[aria-label="素材库"]')).not.toBeNull()
  expect(select().textContent).toBe('视频')
  await click(select())
  expect(select().getAttribute('aria-expanded')).toBe('true')
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  await settle()
  expect(select().getAttribute('aria-expanded')).toBe('false')
  expect(document.querySelector('[aria-label="素材库"]')).not.toBeNull()
})
