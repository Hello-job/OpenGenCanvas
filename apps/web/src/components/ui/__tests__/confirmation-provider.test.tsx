// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmationProvider } from '@opengencanvas/ui/components/ui/confirmation-provider'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'

let host: HTMLDivElement
let root: Root
const approved = vi.fn<() => void>()
const cancelled = vi.fn<() => void>()

function Action() {
  const confirm = useAppConfirmation()
  return (
    <Button
      onClick={async () => {
        if (await confirm('保留原来的确认和取消规则？')) approved()
        else cancelled()
      }}
    >
      执行操作
    </Button>
  )
}
function Nested() {
  const [open, setOpen] = useState(true)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content aria-describedby={undefined}>
          <Dialog.Title>原编辑面板</Dialog.Title>
          <Action />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
function MenuAction() {
  const [open, setOpen] = useState(false)
  const confirm = useAppConfirmation()
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button>团队操作</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content>
          <Button
            onClick={async () => {
              setOpen(false)
              if (await confirm('归档此团队？')) approved()
            }}
          >
            归档团队
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  approved.mockClear()
  cancelled.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
async function render(children = <Action />) {
  await act(async () => root.render(<ConfirmationProvider>{children}</ConfirmationProvider>))
}
async function click(label: string) {
  const button = Array.from(document.querySelectorAll('button')).find(
    (element) => element.textContent === label,
  )!
  await act(async () => button.click())
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

it('does not run an action before approval and preserves cancellation and double-click safety', async () => {
  await render()
  await click('执行操作')
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    '保留原来的确认和取消规则？',
  )
  expect(approved).not.toHaveBeenCalled()
  await click('取消')
  expect(cancelled).toHaveBeenCalledOnce()
  expect(approved).not.toHaveBeenCalled()
  await settle()
  await click('执行操作')
  const approve = Array.from(document.querySelectorAll('button')).find(
    (element) => element.textContent === '确定',
  )!
  await act(async () => {
    approve.click()
    approve.click()
  })
  expect(approved).toHaveBeenCalledOnce()
})

it('cancels when the owning component unmounts while keeping the shared provider mounted', async () => {
  await render()
  await click('执行操作')
  await render(<div />)
  expect(cancelled).toHaveBeenCalledOnce()
  expect(approved).not.toHaveBeenCalled()
  await settle()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
})

it('keeps the parent editor open and returns focus after nested Escape cancellation', async () => {
  await render(<Nested />)
  const trigger = Array.from(document.querySelectorAll('button')).find(
    (element) => element.textContent === '执行操作',
  )!
  trigger.focus()
  await click('执行操作')
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  await settle()
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('原编辑面板')
  expect(document.activeElement).toBe(trigger)
  expect(approved).not.toHaveBeenCalled()
})

it('returns focus to a menu trigger when its selected item has already closed', async () => {
  await render(<MenuAction />)
  await click('团队操作')
  const trigger = Array.from(document.querySelectorAll('button')).find(
    (element) => element.textContent === '团队操作',
  )!
  const item = Array.from(document.querySelectorAll('button')).find(
    (element) => element.textContent === '归档团队',
  )!
  item.focus()
  await click('归档团队')
  await settle()
  await click('取消')
  await settle()
  expect(approved).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(trigger)
})
