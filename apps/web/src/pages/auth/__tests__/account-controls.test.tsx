// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import type * as Router from '@tanstack/react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountControls } from '@/pages/auth/components/account-controls'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { PanelNavigationGuardContext } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { User } from '@/lib/auth'

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn<(text: string) => Promise<boolean>>() }))
vi.mock('@opengencanvas/ui/hooks/use-app-confirmation', () => ({
  useAppConfirmation: () => confirm,
}))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  useBlocker: vi.fn<() => void>(),
}))
vi.mock('@opengencanvas/client/services/api/auth', () => ({
  accountRequest: vi.fn<typeof accountRequest>(),
}))
const user = { id: 'me', email: 'me@example.invalid', role: 'user' } as User
let host: HTMLDivElement
let root: Root
const guards = new Set<() => boolean | Promise<boolean>>()
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.resetAllMocks()
  guards.clear()
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () =>
    root.render(
      <ToastProvider>
        <PanelNavigationGuardContext.Provider value={guards}>
          <AccountControls user={user} />
        </PanelNavigationGuardContext.Provider>
      </ToastProvider>,
    ),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})
async function fill(name: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function submit() {
  await act(async () => {
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}
it('disables password fields and submission before hydration and only supports POST', () => {
  const server = document.createElement('div')
  server.innerHTML = renderToString(<AccountControls user={user} />)
  const form = server.querySelector('form')!
  expect(form.method).toBe('post')
  expect(form.getAttribute('action')).toBe('/api/v1/auth/password')
  expect(form.querySelector('fieldset')?.disabled).toBe(true)
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
  expect(host.querySelector('fieldset')?.disabled).toBe(false)
})

it('keeps password mismatch validation before any request', async () => {
  await fill('password', 'test-only-password')
  await fill('confirm', 'different-test-password')
  await submit()
  expect(document.querySelector('ol[aria-label="通知"]')?.textContent).toContain('两次密码不一致')
  expect(accountRequest).not.toHaveBeenCalled()
})
it('blocks duplicate submissions and dismissal while pending, then preserves the draft on failure', async () => {
  let reject!: (error: Error) => void
  vi.mocked(accountRequest).mockImplementation(
    () =>
      new Promise((_, fail) => {
        reject = fail
      }),
  )
  await fill('currentPassword', 'test-only-current')
  await fill('password', 'test-only-password')
  await fill('confirm', 'test-only-password')
  await submit()
  await submit()
  expect(accountRequest).toHaveBeenCalledTimes(1)
  expect(accountRequest).toHaveBeenCalledWith('auth/password', {
    currentPassword: 'test-only-current',
    password: 'test-only-password',
  })
  expect(host.querySelector('fieldset')?.disabled).toBe(true)
  expect(await [...guards][0]!()).toBe(false)
  await act(async () => {
    reject(new Error('保存失败'))
  })
  expect(document.querySelector('ol[aria-label="通知"]')?.textContent).toContain('保存失败')
  expect(host.querySelector('fieldset')?.disabled).toBe(false)
  expect(host.querySelector<HTMLInputElement>('input[name="password"]')?.value).toBe(
    'test-only-password',
  )
})
it('allows switching sections with unsaved password input', async () => {
  await fill('currentPassword', 'test-only-current')
  expect(await [...guards][0]!()).toBe(true)
  expect(confirm).not.toHaveBeenCalled()
})
