// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FeishuPanel } from '@/pages/integrations/components/feishu/feishu-panel'
import {
  getFeishuConnection,
  saveFeishuPermissions,
  getFeishuPermissionCatalog,
  importFeishuDocument,
  type authorizeFeishu,
  type disconnectFeishu,
  beginFeishuSetup,
  pollFeishuSetup,
  type cancelFeishuSetup,
} from '@/pages/integrations/services/integrations'
import type { components } from '@opengencanvas/contracts'
import {
  FEISHU_CAPABILITIES,
  DOCUMENT_SCOPES,
  capabilityScopes,
  permissionCatalog,
} from '@tests/fixtures/feishu-permissions'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { AgentFile } from '@opengencanvas/client/types/agent'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'

vi.mock('@/pages/integrations/services/integrations', () => ({
  getFeishuConnection: vi.fn<typeof getFeishuConnection>(),
  saveFeishuPermissions: vi.fn<typeof saveFeishuPermissions>(),
  getFeishuPermissionCatalog: vi.fn<typeof getFeishuPermissionCatalog>(),
  importFeishuDocument: vi.fn<typeof importFeishuDocument>(),
  authorizeFeishu: vi.fn<typeof authorizeFeishu>(),
  disconnectFeishu: vi.fn<typeof disconnectFeishu>(),
  beginFeishuSetup: vi.fn<typeof beginFeishuSetup>(),
  pollFeishuSetup: vi.fn<typeof pollFeishuSetup>(),
  cancelFeishuSetup: vi.fn<typeof cancelFeishuSetup>(),
}))
type Status = components['schemas']['FeishuConnection']
function status(overrides: Partial<Status> = {}): Status {
  return {
    available: true,
    state: 'connected',
    hasApplication: true,
    displayName: '测试账号',
    version: 1,
    catalogVersion: permissionCatalog.version,
    selectedUserScopes: capabilityScopes(overrides.selectedCapabilities ?? FEISHU_CAPABILITIES),
    selectedTenantScopes: [],
    grantedUserScopes: capabilityScopes(
      overrides.grantedCapabilities ?? ['read_docx_link', 'read_wiki_docx_link'],
    ),
    selectedCapabilities: [...FEISHU_CAPABILITIES],
    grantedCapabilities: ['read_docx_link', 'read_wiki_docx_link'],
    capabilities: ['read_docx_link', 'read_wiki_docx_link'],
    missingScopes: [],
    ...overrides,
  }
}
let root: Root
let host: HTMLDivElement
let client: QueryClient
const imported = vi.fn<(file: AgentFile) => void>()
const busy = vi.fn<(busy: boolean) => void>()
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.mocked(getFeishuPermissionCatalog).mockResolvedValue(permissionCatalog)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      capabilities: ['read_docx_link', 'read_wiki_docx_link'],
      missingScopes: [],
      available: true,
      hasApplication: true,
      state: 'connected',
      displayName: '测试账号',
    }),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
async function render(userId = 'test-user') {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ToastProvider modalErrors>
          <FeishuPanel userId={userId} onImported={imported} onBusyChange={busy} />
        </ToastProvider>
      </QueryClientProvider>,
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}
async function renderAdvanced() {
  await render()
  await clickButton('高级设置')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}
async function url(value: string) {
  await act(async () => {
    const input = host.querySelector('form input')!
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
function checkbox(name: string) {
  return Array.from(host.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')).find(
    (button) => button.closest('label')?.textContent?.includes(name),
  )!
}
async function clickButton(name: string) {
  await act(async () => {
    Array.from(host.querySelectorAll('button'))
      .find((button) => button.textContent === name)!
      .click()
  })
}
it('keeps the normal connection flow independent of the optional permission directory', async () => {
  vi.mocked(getFeishuPermissionCatalog).mockRejectedValue(new Error('权限目录不可用'))
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      state: 'disconnected',
      hasApplication: false,
      capabilities: [],
      displayName: '',
    }),
  )
  vi.spyOn(window, 'open').mockReturnValue({
    close: vi.fn<() => void>(),
    location: { replace: vi.fn<(url: string) => void>() },
  } as unknown as Window)
  vi.mocked(beginFeishuSetup).mockResolvedValue({
    requestId: 'create-app',
    step: 'application',
    state: 'pending',
    verificationUrl: 'https://open.feishu.cn/page/cli?user_code=public-code',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    pollAfterMs: 5000,
  })
  await render()
  expect(getFeishuPermissionCatalog).not.toHaveBeenCalled()
  expect(host.querySelector('[role="checkbox"]')).toBeNull()
  expect(host.textContent).not.toContain('复制权限配置')
  expect(host.textContent).not.toContain('重新授权')
  await clickButton('高级设置')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(document.body.textContent).toContain('权限目录读取失败')
  await clickButton('高级设置')
  expect(document.body.textContent).not.toContain('权限目录读取失败')
  await clickButton('连接飞书')
  expect(beginFeishuSetup).toHaveBeenCalledTimes(1)
  expect(saveFeishuPermissions).not.toHaveBeenCalled()
})

it('protects a permission draft until it is saved or reset', async () => {
  await renderAdvanced()
  await act(async () => checkbox('文档读取').click())
  expect(busy).toHaveBeenLastCalledWith(true)
  for (const label of ['高级设置', '断开连接', '重新授权']) {
    const button = Array.from(host.querySelectorAll('button')).find(
      (element) => element.textContent === label,
    )!
    expect(button.disabled).toBe(true)
  }
  await clickButton('撤销')
  expect(busy).toHaveBeenLastCalledWith(false)
  await clickButton('高级设置')
  expect(host.querySelector('[role="checkbox"]')).toBeNull()
  expect(getFeishuPermissionCatalog).toHaveBeenCalledTimes(1)
})

it('saves the selected capabilities and disables content import without changing provider consent', async () => {
  const selected = ['search_documents', 'browse_files'] as const
  vi.mocked(saveFeishuPermissions).mockResolvedValue(
    status({
      version: 2,
      selectedCapabilities: [...selected],
      capabilities: [...selected],
      grantedCapabilities: [...FEISHU_CAPABILITIES],
    }),
  )
  await renderAdvanced()
  await act(async () => {
    checkbox('文档读取').click()
  })
  await act(async () => {
    checkbox('知识库读取').click()
  })
  expect(saveFeishuPermissions).not.toHaveBeenCalled()
  expect(host.textContent).toContain('保存选择')
  await clickButton('保存选择')
  expect(vi.mocked(saveFeishuPermissions).mock.calls[0][0]).toEqual({
    version: 1,
    catalogVersion: permissionCatalog.version,
    userScopes: DOCUMENT_SCOPES.filter(
      (scope) => !['docx:document:readonly', 'wiki:wiki:readonly'].includes(scope),
    ),
    tenantScopes: [],
  })
  expect(checkbox('文档读取').getAttribute('aria-checked')).toBe('false')
  expect(host.querySelector('form input')).toBeNull()
  expect(host.textContent).toContain('已授权')
  expect(beginFeishuSetup).not.toHaveBeenCalled()
})
it('allows saving an empty selection and prevents starting an empty authorization', async () => {
  vi.mocked(saveFeishuPermissions).mockResolvedValue(
    status({
      version: 2,
      selectedCapabilities: [],
      capabilities: [],
      grantedCapabilities: [...FEISHU_CAPABILITIES],
    }),
  )
  await renderAdvanced()
  if (checkbox('全选').getAttribute('aria-checked') === 'mixed')
    await act(async () => checkbox('全选').click())
  await act(async () => checkbox('全选').click())
  await clickButton('保存选择')
  expect(vi.mocked(saveFeishuPermissions).mock.calls[0][0].userScopes).toEqual([])
  const authorize = Array.from(host.querySelectorAll('button')).find((button) =>
    button.textContent?.includes('重新授权'),
  )
  expect(authorize).toBeUndefined()
  expect(beginFeishuSetup).not.toHaveBeenCalled()
})
it('keeps the draft on a version conflict without retrying or overwriting another client', async () => {
  await renderAdvanced()
  await act(async () => checkbox('文档读取').click())
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      version: 2,
      selectedCapabilities: ['browse_files'],
      capabilities: ['browse_files'],
    }),
  )
  vi.mocked(saveFeishuPermissions).mockRejectedValue(new APIError(409, 'feishu_connection_changed'))
  await clickButton('保存选择')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(saveFeishuPermissions).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toContain('飞书连接已有变更')
  expect(checkbox('知识库读取').getAttribute('aria-checked')).toBe('true')
  await clickButton('撤销')
  expect(checkbox('知识库读取').getAttribute('aria-checked')).toBe('false')
  expect(checkbox('云盘浏览').getAttribute('aria-checked')).toBe('true')
})
it('offers message, calendar and contact scopes and persists them without limiting to document tools', async () => {
  const scopes = [
    ...DOCUMENT_SCOPES,
    'im:message:readonly',
    'calendar:calendar.event:read',
    'contact:user.base:readonly',
  ]
  vi.mocked(saveFeishuPermissions).mockResolvedValue(
    status({ version: 2, selectedUserScopes: scopes }),
  )
  await renderAdvanced()
  for (const name of ['读取消息', '读取日程', '读取通讯录']) {
    await act(async () => checkbox(name).click())
  }
  await clickButton('保存选择')
  expect(vi.mocked(saveFeishuPermissions).mock.calls[0][0].userScopes).toEqual(scopes)
  expect(vi.mocked(saveFeishuPermissions).mock.calls[0][0].tenantScopes).toEqual([])
})
it('keeps application scopes separate and copies the saved native console configuration', async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue()
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.mocked(saveFeishuPermissions).mockResolvedValue(
    status({ version: 2, selectedTenantScopes: ['im:message:send_as_bot'] }),
  )
  await renderAdvanced()
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[role="tab"][data-tabs-value="tenant"]')!.click(),
  )
  await act(async () => checkbox('机器人发送消息').click())
  await clickButton('保存选择')
  expect(vi.mocked(saveFeishuPermissions).mock.calls[0][0].tenantScopes).toEqual([
    'im:message:send_as_bot',
  ])
  expect(vi.mocked(saveFeishuPermissions).mock.calls[0][0].userScopes).not.toContain(
    'im:message:send_as_bot',
  )
  await clickButton('复制权限配置')
  expect(JSON.parse(writeText.mock.calls[0][0]).scopes.tenant).toEqual(['im:message:send_as_bot'])
  expect(host.textContent).toContain('已复制')
})
it('finishes application-only setup without opening a user OAuth step', async () => {
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      state: 'disconnected',
      hasApplication: false,
      selectedCapabilities: [],
      selectedUserScopes: [],
      selectedTenantScopes: ['im:message:send_as_bot'],
      capabilities: [],
      grantedUserScopes: [],
    }),
  )
  const app = {
    requestId: 'app-only',
    step: 'application' as const,
    state: 'pending' as const,
    verificationUrl: 'https://open.feishu.cn/page/cli?user_code=public-code',
    userAuthorizationRequired: false,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    pollAfterMs: 5000,
  }
  vi.mocked(beginFeishuSetup).mockResolvedValue(app)
  vi.mocked(pollFeishuSetup).mockResolvedValue({ ...app, state: 'complete' })
  vi.spyOn(window, 'open').mockReturnValue({
    close: vi.fn<() => void>(),
    location: { replace: vi.fn<(url: string) => void>() },
  } as unknown as Window)
  await render()
  vi.useFakeTimers()
  await clickButton('连接飞书')
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      state: 'application_ready',
      hasApplication: true,
      selectedCapabilities: [],
      selectedUserScopes: [],
      selectedTenantScopes: ['im:message:send_as_bot'],
      capabilities: [],
      grantedUserScopes: [],
    }),
  )
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5050)
  })
  expect(beginFeishuSetup).toHaveBeenCalledTimes(1)
  expect(host.textContent).toContain('待在飞书开通应用权限')
  expect(host.textContent).not.toContain('复制权限配置')
  await clickButton('高级设置')
  expect(host.textContent).toContain('复制权限配置')
})
it('retries an uncertain import with the same request ID and inserts a cached snapshot once', async () => {
  vi.mocked(importFeishuDocument).mockRejectedValueOnce(new Error('读取结果未知'))
  const file = { id: 'saved-file', name: '参考.txt' } as AgentFile
  vi.mocked(importFeishuDocument).mockResolvedValueOnce(file)
  await render()
  await url('https://tenant.feishu.cn/docx/document123')
  await submit()
  expect(document.body.textContent).toContain('读取结果未知')
  expect(imported).not.toHaveBeenCalled()
  const input = vi.mocked(importFeishuDocument).mock.calls[0][0]
  await submit()
  expect(vi.mocked(importFeishuDocument).mock.calls[1][0]).toEqual(input)
  expect(imported).toHaveBeenCalledExactlyOnceWith(file)
  expect(client.getQueryData(['agent-file', 'test-user', file.id])).toEqual(file)
  expect(busy.mock.calls.slice(-4)).toEqual([[true], [false], [true], [false]])
})
it('does not insert an in-flight document into a different user context', async () => {
  let finish!: (file: AgentFile) => void
  vi.mocked(importFeishuDocument).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  await render()
  await url('https://tenant.feishu.cn/docx/document123')
  await submit()
  await render('other-user')
  await act(async () => finish({ id: 'old-user-file' } as AgentFile))
  expect(imported).not.toHaveBeenCalled()
  expect(client.getQueryData(['agent-file', 'other-user', 'old-user-file'])).toBeUndefined()
})
it('shows a real configuration error without offering an unusable authorization action', async () => {
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      capabilities: [],
      missingScopes: [],
      available: false,
      hasApplication: false,
      state: 'disconnected',
      displayName: '',
    }),
  )
  await render()
  expect(document.body.textContent).toContain('连接加密服务不可用')
  expect(host.querySelector('form input')).toBeNull()
  expect(host.querySelector('button')).toBeNull()
})

it('keeps document reading available and supplements an existing grant without recreating its app', async () => {
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      available: true,
      hasApplication: true,
      state: 'connected',
      displayName: '已有账号',
      capabilities: ['read_docx_link', 'read_wiki_docx_link'],
      missingScopes: [
        'search:docs:read',
        'space:document:retrieve',
        'drive:drive.metadata:readonly',
      ],
      applicationUrl: 'https://open.feishu.cn/app/cli_existing',
    }),
  )
  const replace = vi.fn<(url: string) => void>()
  vi.spyOn(window, 'open').mockReturnValue({
    close: vi.fn<() => void>(),
    location: { replace },
  } as unknown as Window)
  vi.mocked(beginFeishuSetup).mockResolvedValue({
    requestId: 'supplement-grant',
    step: 'authorization',
    state: 'pending',
    verificationUrl: 'https://accounts.feishu.cn/device?user_code=supplement',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    pollAfterMs: 5000,
  })
  await render()
  expect(host.textContent).toContain('待补充授权')
  expect(host.textContent).not.toContain('文档读取')
  expect(host.textContent).not.toContain('文档搜索')
  expect(getFeishuPermissionCatalog).not.toHaveBeenCalled()
  expect(host.querySelector('form input')).not.toBeNull()
  expect(host.querySelector('a')?.href).toBe('https://open.feishu.cn/app/cli_existing')
  await act(async () => {
    Array.from(host.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('补充授权'))!
      .click()
  })
  expect(vi.mocked(beginFeishuSetup).mock.calls[0][0].step).toBe('authorization')
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    'https://accounts.feishu.cn/device?user_code=supplement',
  )
  expect(importFeishuDocument).not.toHaveBeenCalled()
})

it('keeps creation open and waits for an explicit click before opening authorization', async () => {
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      capabilities: [],
      missingScopes: [],
      available: true,
      hasApplication: false,
      state: 'disconnected',
      displayName: '',
    }),
  )
  const app = {
    requestId: 'application-step',
    step: 'application' as const,
    state: 'pending' as const,
    verificationUrl: 'https://open.feishu.cn/page/cli?user_code=public-code',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    pollAfterMs: 5000,
  }
  const authorization = {
    ...app,
    requestId: 'authorization-step',
    step: 'authorization' as const,
    verificationUrl: 'https://accounts.feishu.cn/device?user_code=public-code',
  }
  vi.mocked(beginFeishuSetup).mockResolvedValueOnce(app).mockResolvedValueOnce(authorization)
  const closeCreation = vi.fn<() => void>()
  const replaceCreation = vi.fn<(url: string) => void>()
  const closeAuthorization = vi.fn<() => void>()
  vi.spyOn(window, 'open')
    .mockReturnValueOnce({
      closed: false,
      close: closeCreation,
      location: { replace: replaceCreation },
    } as unknown as Window)
    .mockReturnValueOnce({
      closed: false,
      close: closeAuthorization,
    } as unknown as Window)
  await render()
  expect(host.textContent).toContain('连接飞书')
  expect(getFeishuPermissionCatalog).not.toHaveBeenCalled()
  expect(host.textContent).not.toContain('App ID')
  expect(host.textContent).not.toContain('Secret')
  vi.useFakeTimers()
  const connect = async () =>
    act(async () => {
      Array.from(host.querySelectorAll('button'))
        .find((button) => button.textContent === '连接飞书')!
        .click()
    })
  await connect()
  expect(vi.mocked(beginFeishuSetup).mock.calls[0][0].step).toBe('application')
  expect(replaceCreation).toHaveBeenCalledExactlyOnceWith(app.verificationUrl)
  expect(host.textContent).toContain('第 1/2 步：创建飞书应用')
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      capabilities: [],
      missingScopes: [],
      available: true,
      hasApplication: true,
      state: 'reauth_required',
      displayName: '',
    }),
  )
  vi.mocked(pollFeishuSetup).mockResolvedValueOnce({ ...app, state: 'complete', pollAfterMs: 0 })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4999)
  })
  expect(pollFeishuSetup).not.toHaveBeenCalled()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30)
  })
  expect(host.textContent).toContain('第 2/2 步：授权飞书')
  expect(host.querySelector('form input')).toBeNull()
  expect(window.open).toHaveBeenCalledTimes(1)
  expect(vi.mocked(beginFeishuSetup).mock.calls[1][0].step).toBe('authorization')
  expect(replaceCreation).toHaveBeenCalledTimes(1)
  expect(closeCreation).not.toHaveBeenCalled()
  await clickButton('打开授权窗口')
  expect(window.open).toHaveBeenLastCalledWith(
    authorization.verificationUrl,
    '_blank',
    'popup,width=600,height=760',
  )
  expect(beginFeishuSetup).toHaveBeenCalledTimes(2)
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      capabilities: ['read_docx_link', 'read_wiki_docx_link'],
      missingScopes: [],
      available: true,
      hasApplication: true,
      state: 'connected',
      displayName: '已授权账号',
    }),
  )
  vi.mocked(pollFeishuSetup).mockResolvedValueOnce({
    ...authorization,
    state: 'complete',
    pollAfterMs: 0,
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5050)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30)
  })
  expect(host.textContent).toContain('已授权账号')
  expect(host.querySelector('form input')).not.toBeNull()
  expect(closeAuthorization).toHaveBeenCalledTimes(1)
  expect(closeCreation).not.toHaveBeenCalled()
})

it('retries a blocked authorization window without restarting the saved flow', async () => {
  const setup = {
    requestId: 'blocked-authorization',
    step: 'authorization' as const,
    state: 'pending' as const,
    verificationUrl: 'https://accounts.feishu.cn/device?user_code=public-code',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    pollAfterMs: 5000,
  }
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({ state: 'reauth_required', displayName: '', capabilities: [], setup }),
  )
  const open = vi
    .spyOn(window, 'open')
    .mockReturnValueOnce(null)
    .mockReturnValueOnce({
      closed: false,
      close: vi.fn<() => void>(),
    } as unknown as Window)
  await render()
  expect(host.textContent).toContain('第 2/2 步：授权飞书')
  expect(open).not.toHaveBeenCalled()
  await clickButton('打开授权窗口')
  expect(document.body.textContent).toContain('请允许浏览器弹出飞书授权窗口')
  await clickButton('打开授权窗口')
  expect(document.body.textContent).not.toContain('请允许浏览器弹出飞书授权窗口')
  expect(open.mock.calls.map(([target]) => target)).toEqual([
    setup.verificationUrl,
    setup.verificationUrl,
  ])
  expect(beginFeishuSetup).not.toHaveBeenCalled()
})

it('reopens a pending authorization on the first click even while polling', async () => {
  const setup = {
    requestId: 'pending-authorization',
    step: 'authorization' as const,
    state: 'pending' as const,
    verificationUrl: 'https://accounts.feishu.cn/device?user_code=public-code',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    pollAfterMs: 5000,
  }
  vi.mocked(getFeishuConnection).mockResolvedValue(
    status({
      capabilities: [],
      missingScopes: [],
      available: true,
      hasApplication: true,
      state: 'reauth_required',
      displayName: '',
    }),
  )
  let finish!: (value: typeof setup) => void
  vi.mocked(pollFeishuSetup).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const open = vi
    .spyOn(window, 'open')
    .mockReturnValue({ close: vi.fn<() => void>() } as unknown as Window)
  await render()
  vi.useFakeTimers()
  await act(async () => {
    client.setQueryData(['feishu-connection', 'test-user'], {
      capabilities: [],
      missingScopes: [],
      available: true,
      hasApplication: true,
      state: 'reauth_required',
      displayName: '',
      setup,
    })
    await vi.advanceTimersByTimeAsync(1)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000)
  })
  expect(pollFeishuSetup).toHaveBeenCalledTimes(1)
  await act(async () => {
    Array.from(host.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('打开授权窗口'))!
      .click()
  })
  expect(open).toHaveBeenCalledExactlyOnceWith(
    setup.verificationUrl,
    '_blank',
    'popup,width=600,height=760',
  )
  expect(beginFeishuSetup).not.toHaveBeenCalled()
  await act(async () => finish(setup))
})
