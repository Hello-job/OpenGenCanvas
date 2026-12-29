// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useBlocker } from '@tanstack/react-router'
import { TeamDialog } from '@/pages/teams/components/overview/team-dialog'
import { PanelNavigationGuardContext } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { ConfirmationProvider } from '@opengencanvas/ui/components/ui/confirmation-provider'

vi.mock('@tanstack/react-router', () => ({ useBlocker: vi.fn<typeof useBlocker>() }))
let host: HTMLDivElement
let root: Root
const close = vi.fn<() => void>()
const guards = new Set<() => boolean | Promise<boolean>>()
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.clearAllMocks()
  guards.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
async function render(busy = false, dirty = true, open = true) {
  await act(async () =>
    root.render(
      <ConfirmationProvider>
        <PanelNavigationGuardContext.Provider value={guards}>
          <TeamDialog title="邀请成员" open={open} busy={busy} dirty={dirty} onClose={close}>
            <input aria-label="账号邮箱" defaultValue="draft@example.invalid" />
          </TeamDialog>
        </PanelNavigationGuardContext.Provider>
      </ConfirmationProvider>,
    ),
  )
}
async function click(label: string) {
  const button = [...document.querySelectorAll('button')].find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label,
  )
  expect(button).toBeDefined()
  await act(async () => button!.click())
}
it('closes a dirty draft immediately', async () => {
  await render()
  await click('关闭')
  expect(close).toHaveBeenCalledTimes(1)
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
})
it('blocks local panel transitions and route unload while a write is in flight', async () => {
  await render(true)
  expect(await [...guards][0]!()).toBe(false)
  expect(document.querySelector<HTMLButtonElement>('[aria-label="关闭"]')?.disabled).toBe(true)
  expect(vi.mocked(useBlocker).mock.lastCall?.[0]).toMatchObject({ enableBeforeUnload: true })
  // Reuse the registration after a render: it must read the newest state.
  await render(false, false)
  expect(guards.size).toBe(1)
  expect(await [...guards][0]!()).toBe(true)
  expect(vi.mocked(useBlocker).mock.lastCall?.[0]).toMatchObject({ enableBeforeUnload: false })
})
it('allows panel switches with an idle draft or a closed form', async () => {
  await render()
  expect(await [...guards][0]!()).toBe(true)
  await render(false, true, false)
  expect(await [...guards][0]!()).toBe(true)
})
