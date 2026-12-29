// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  AnimatedSidebar,
  AnimatedSidebarProvider,
  AnimatedSidebarTrigger,
} from '@/components/ui/beui/animated-sidebar'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'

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

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250))
  })
}

it('closes mobile navigation on Escape with an unopened scope menu and returns focus', async () => {
  await act(async () =>
    root.render(
      <AnimatedSidebarProvider open onOpenChange={() => {}}>
        <AnimatedSidebar>
          <AnimatedSidebarTrigger restoreFocus={false} />
          <Select value="personal">
            <SelectTrigger aria-label="资源空间">个人空间</SelectTrigger>
            <SelectContent keepMounted={false}>
              <SelectItem value="personal">个人空间</SelectItem>
              <SelectItem value="team">团队</SelectItem>
            </SelectContent>
          </Select>
        </AnimatedSidebar>
        <AnimatedSidebarTrigger />
      </AnimatedSidebarProvider>,
    ),
  )
  const trigger = host.querySelector<HTMLButtonElement>('button')!
  await act(async () => trigger.click())
  await settle()
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  expect(document.querySelector('[role="listbox"]')).toBeNull()
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  await settle()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  // Radix restores focus on the timer after the animated portal unmounts.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(document.activeElement).toBe(trigger)
})
