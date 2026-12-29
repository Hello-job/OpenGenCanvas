// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type * as Router from '@tanstack/react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { UsersAdmin } from '@/pages/admin/users/users-page'
import { ConfirmationProvider } from '@opengencanvas/ui/components/ui/confirmation-provider'
import * as authApi from '@opengencanvas/client/services/api/auth'
import type { User } from '@/lib/auth'

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  useBlocker: vi.fn<() => void>(),
}))

vi.mock('@opengencanvas/client/services/api/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof authApi>()),
  accountRequest: vi.fn<typeof accountRequest>(),
}))
const { APIError, accountRequest } = authApi
const member: User = {
  id: 'member',
  email: 'member@example.test',
  role: 'user',
  disabled: false,
  version: 1,
  emailVerified: true,
  createdAt: '2026-11-09T00:00:00Z',
}
const self: User = { ...member, id: 'admin', role: 'admin' }
let host: HTMLDivElement
let root: Root
let client: QueryClient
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
      disconnect() {}
    },
  )
  vi.mocked(accountRequest).mockReset()
  vi.mocked(accountRequest).mockImplementation(async (path) =>
    path.startsWith('admin/users?')
      ? { users: [member] }
      : { setupUrl: 'https://example.test/setup' },
  )
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['admin-users', 0], { users: [member] })
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  vi.unstubAllGlobals()
})
async function render() {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ConfirmationProvider>
          <UsersAdmin self={self} />
        </ConfirmationProvider>
      </QueryClientProvider>,
    ),
  )
}
async function click(label: string) {
  if (['禁用', '重置密码'].includes(label)) {
    const trigger = document.querySelector<HTMLButtonElement>(
      `[aria-label="${member.email} 用户操作"]`,
    )!
    await act(async () => trigger.click())
  }
  const scope = document.querySelector('[role="alertdialog"]') ?? document
  const button = Array.from(scope.querySelectorAll('button')).find(
    (element) => element.textContent === label,
  )!
  await act(async () => button.click())
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
}

it('does not update permissions on cancel and keeps the exact target and request after approval', async () => {
  await render()
  await settle()
  await click('禁用')
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(member.email)
  expect(accountRequest).not.toHaveBeenCalledWith('admin/users/member', expect.anything(), 'PATCH')
  await click('取消')
  await settle()
  expect(accountRequest).not.toHaveBeenCalledWith('admin/users/member', expect.anything(), 'PATCH')
  await click('禁用')
  await click('确定')
  expect(accountRequest).toHaveBeenCalledWith(
    'admin/users/member',
    { disabled: true, version: member.version },
    'PATCH',
  )
})

it('does not reset a password before confirmation and preserves the setup result after approval', async () => {
  await render()
  await settle()
  await click('重置密码')
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    '现有登录会话将失效',
  )
  await click('取消')
  await settle()
  expect(accountRequest).not.toHaveBeenCalledWith('admin/users/member/reset-password', {})
  await click('重置密码')
  await click('确定')
  expect(accountRequest).toHaveBeenCalledWith('admin/users/member/reset-password', {})
  expect(document.querySelector('[aria-label="设置密码链接"]')).not.toBeNull()
})

async function clickSelector(selector: string) {
  const button = document.querySelector<HTMLButtonElement>(selector)
  expect(button).not.toBeNull()
  await act(async () => button!.click())
}

async function chooseAdminRole() {
  const trigger = document.querySelector<HTMLButtonElement>(
    `[aria-label="${member.email} 的角色"]`,
  )!
  await act(async () => trigger.click())
  const list = document.getElementById(trigger.getAttribute('aria-controls')!)
  const option = list?.querySelector<HTMLButtonElement>('[data-listbox-id="admin"]')
  expect(option).toBeTruthy()
  await act(async () => option!.click())
}

it('keeps the role draft on cancel and sends the chosen role only after confirmation', async () => {
  await render()
  await settle()
  await clickSelector(`[aria-label="编辑 ${member.email} 的权限"]`)
  await chooseAdminRole()
  await click('保存')
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('确定更新')
  await click('取消')
  await settle()
  expect(accountRequest).not.toHaveBeenCalledWith('admin/users/member', expect.anything(), 'PATCH')
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('管理员')
  await click('保存')
  await click('确定')
  expect(accountRequest).toHaveBeenCalledWith(
    'admin/users/member',
    { role: 'admin', version: member.version },
    'PATCH',
  )
})

it('reloads on a permissions conflict and keeps the stale draft from being resubmitted', async () => {
  let updated = false
  vi.mocked(accountRequest).mockImplementation(async (_path, _input, method) => {
    if (method === 'PATCH') {
      updated = true
      throw new APIError(409, 'account_version_conflict')
    }
    return { users: [updated ? { ...member, disabled: true, version: 2 } : member] }
  })
  await render()
  await settle()
  await clickSelector(`[aria-label="编辑 ${member.email} 的权限"]`)
  await chooseAdminRole()
  await click('保存')
  await click('确定')
  await settle()

  const drawer = document.querySelector('[role="dialog"]')!
  expect(drawer.textContent).toContain('用户权限已更新')
  expect(drawer.textContent).toContain('管理员')
  expect(drawer.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
  expect(vi.mocked(accountRequest).mock.calls.filter((call) => call[2] === 'PATCH')).toHaveLength(1)
  expect(host.textContent).toContain('已禁用')
})

it('keeps a failed creation draft open and blocks closing while the request is pending', async () => {
  await render()
  await settle()
  await click('创建用户')
  const input = document.querySelector<HTMLInputElement>('#new-email')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      'new@example.test',
    )
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  let reject: (reason: Error) => void = () => {}
  vi.mocked(accountRequest).mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail
      }),
  )
  await click('创建')
  expect(document.querySelector<HTMLButtonElement>('[aria-label="关闭编辑"]')?.disabled).toBe(true)
  await act(async () => reject(new Error('邮箱已存在')))
  expect(document.querySelector<HTMLInputElement>('#new-email')?.value).toBe('new@example.test')
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('邮箱已存在')
})

it('disables creation and permission changes after a failed refresh of cached users', async () => {
  await render()
  await settle()
  vi.mocked(accountRequest).mockRejectedValue(new Error('读取失败'))
  await act(async () => {
    await client.refetchQueries({ queryKey: ['admin-users'] })
  })
  await settle()
  expect(
    document.querySelector<HTMLButtonElement>(`[aria-label="编辑 ${member.email} 的权限"]`)
      ?.disabled,
  ).toBe(true)
  expect(
    document.querySelector<HTMLButtonElement>(`[aria-label="${member.email} 用户操作"]`)?.disabled,
  ).toBe(true)
  expect(
    [...document.querySelectorAll('button')].find((button) => button.textContent === '创建用户')
      ?.disabled,
  ).toBe(true)
})

it('filters the current page from the status cards and keeps zero-count filters available', async () => {
  await render()
  await settle()
  const cards = Array.from(
    host.querySelectorAll<HTMLButtonElement>('[aria-label="本页用户状态"] button'),
  )
  expect(cards.map((button) => button.textContent)).toEqual([
    '本页用户1',
    '本页正常1',
    '本页已禁用0',
  ])
  const [all, , disabled] = cards
  await act(async () => disabled.click())
  expect(disabled.getAttribute('aria-pressed')).toBe('true')
  expect(all.getAttribute('aria-pressed')).toBe('false')
  expect(host.textContent).not.toContain(member.email)
  await act(async () => all.click())
  expect(host.textContent).toContain(member.email)
})
