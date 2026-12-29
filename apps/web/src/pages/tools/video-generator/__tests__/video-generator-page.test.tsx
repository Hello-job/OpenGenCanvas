// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import {
  createRootRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
} from '@tanstack/react-router'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { VideoGeneratorPage } from '@/pages/tools/video-generator/video-generator-page'
import { listVideoToolTasks } from '@/lib/video-tool/services/video-tool'
import type { getImageToolModels } from '@/lib/image-tool/services/image-tool'
import type { listScopes } from '@opengencanvas/client/services/api/teams'
import type { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { builtinModels } from '@tests/fixtures/models'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import type { useVideoToolSubmission } from '@/lib/video-tool/hooks/use-video-tool-submission'
import type { User } from '@/lib/auth'

const submission = vi.hoisted(() => ({
  submit: vi.fn<ReturnType<typeof useVideoToolSubmission>['submit']>(),
  ready: true,
  busy: false,
  pending: null,
}))
vi.mock('@/lib/video-tool/hooks/use-video-tool-submission', () => ({
  useVideoToolSubmission: () => submission,
}))
vi.mock('@/layouts/platform-layout', () => ({
  PlatformLayout: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/platform/tool-tabs', () => ({ ToolTabs: () => null }))
vi.mock('@/lib/video-tool/services/video-tool', () => ({
  listVideoToolTasks: vi.fn<typeof listVideoToolTasks>(),
}))
vi.mock('@/lib/image-tool/services/image-tool', () => ({
  getImageToolModels: vi.fn<typeof getImageToolModels>(),
}))
vi.mock('@opengencanvas/client/services/api/teams', () => ({
  listScopes: vi.fn<typeof listScopes>(),
}))
vi.mock('@/components/media/references/image-reference-picker', () => ({
  ImageToolReferences: ({
    references,
    disabled,
  }: {
    references: ReturnType<typeof useImageToolReferences>
    disabled: boolean
  }) => (
    <button
      disabled={disabled}
      onClick={() => references.addAsset(imageToolReuse.references[0])}
      aria-label="添加测试参考图"
    >
      {references.assets.length}
    </button>
  ),
}))

const user: User = {
  id: 'tool-user',
  email: 'test@example.test',
  role: 'user',
  disabled: false,
  version: 1,
  emailVerified: true,
  createdAt: '2026-11-09T00:00:00Z',
}
const scopeId = `personal:${user.id}`
const model = {
  ...builtinModels.find((item) => item.kind === 'video')!,
  canGenerate: true,
  maxImages: 4,
  maxVideos: 0,
}
let client: QueryClient
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.clearAllMocks()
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
  vi.mocked(listVideoToolTasks).mockResolvedValue({ tasks: [], nextCursor: null })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['video-tool-models'], { models: [model] })
  client.setQueryData(['teams', user.id, 'scopes'], {
    scopes: [{ id: scopeId, permissions: { write: true }, resourcesAvailable: true }],
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
async function render(entry?: { workflow: 'remake'; initialRemakeMode?: 'motion' }) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const routeTree = createRootRoute({
    component: () => <VideoGeneratorPage user={user} {...entry} />,
  })
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()

  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>,
    ),
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}
async function click(label: string) {
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('button')]
  const button =
    buttons.find((item) => item.getAttribute('aria-label') === label) ??
    buttons.find((item) => item.textContent === label)!
  await act(async () => button.click())
}
async function enter(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const prototype =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('retains the mounted form, prompt and image references while switching content tabs', async () => {
  await render()
  const form = host.querySelector('form')!
  const prompt = host.querySelector<HTMLTextAreaElement>('#video-tool-prompt')!
  await enter(prompt, '保留视频输入')
  await click('添加测试参考图')
  expect(host.querySelector('[aria-label="添加测试参考图"]')?.textContent).toBe('1')
  await click('Academy')
  expect(host.querySelector('[aria-label="视频帮助"]')?.closest('[hidden]')).toBeNull()
  await click('作品')
  expect(host.querySelector('form')).toBe(form)
  expect(prompt.value).toBe('保留视频输入')
  expect(host.querySelector('[aria-label="添加测试参考图"]')?.textContent).toBe('1')
  expect(submission.submit).not.toHaveBeenCalled()
  expect(host.querySelector('[role="tab"][aria-label="我的模板"]')).toBeNull()
})

it('preserves the server-side history search across tabs without creating a task', async () => {
  await render()
  await click('搜索作品')
  await enter(host.querySelector<HTMLInputElement>('input[aria-label="搜索作品"]')!, '海边')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(listVideoToolTasks).toHaveBeenLastCalledWith(
    scopeId,
    null,
    '',
    '海边',
    expect.any(AbortSignal),
  )
  await click('Academy')
  await click('作品')
  expect(host.querySelector<HTMLInputElement>('input[aria-label="搜索作品"]')?.value).toBe('海边')
  expect(submission.submit).not.toHaveBeenCalled()
})

it('keeps read-only controls disabled and shows history read errors with a manual refresh', async () => {
  client.setQueryData(['teams', user.id, 'scopes'], {
    scopes: [{ id: scopeId, permissions: { write: false }, resourcesAvailable: true }],
  })
  vi.mocked(listVideoToolTasks).mockRejectedValue(new Error('作品读取失败'))
  await render()
  expect(host.textContent).toContain('只读')
  expect(host.querySelector<HTMLTextAreaElement>('#video-tool-prompt')?.disabled).toBe(true)
  expect(document.body.textContent).toContain('作品读取失败')
  vi.mocked(listVideoToolTasks).mockResolvedValue({ tasks: [], nextCursor: null })
  await click('刷新作品')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(host.textContent).not.toContain('重新读取作品')
  expect(host.querySelector('[aria-label="暂无作品"]')).not.toBeNull()
  expect(submission.submit).not.toHaveBeenCalled()
})

it.each([
  ['motion', '动作模仿'],
  [undefined, '主体替换'],
] as const)(
  'opens the requested remake variant (%s) without submitting a task',
  async (initialRemakeMode, label) => {
    await render({ workflow: 'remake', initialRemakeMode })
    const selected = host.querySelector('[aria-label="复刻模式"] button[aria-pressed="true"]')
    expect(selected?.textContent).toBe(label)
    expect(submission.submit).not.toHaveBeenCalled()
  },
)
