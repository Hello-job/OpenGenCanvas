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
import { ImageGeneratorPage } from '@/pages/tools/image-generator/image-generator-page'
import type { ImageCreationEditor } from '@/lib/image-creations/hooks/use-image-creation-editor'
import type { User } from '@/lib/auth'
import type { ImageTemplate } from '@opengencanvas/client/types/image-creations'
import type { listScopes } from '@opengencanvas/client/services/api/teams'

const state = vi.hoisted(() => ({ editor: undefined as unknown as ImageCreationEditor }))
vi.mock('@/lib/image-creations/hooks/use-image-creation-editor', () => ({
  useImageCreationEditor: () => state.editor,
  freeImageTemplate: { id: 'free', revision: 'free-v1', name: '自由创作' },
}))
vi.mock('@opengencanvas/client/services/api/teams', () => ({
  listScopes: vi.fn<typeof listScopes>(),
}))
vi.mock('@/layouts/platform-layout', () => ({
  PlatformLayout: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/pages/tools/image-generator/components/generation/creation-editor-form', () => ({
  CreationEditorForm: ({
    onTemplates,
    onHelp,
  }: {
    onTemplates: () => void
    onHelp: () => void
  }) => (
    <>
      <button onClick={onTemplates}>更换模板</button>
      <button onClick={onHelp}>图片生成器帮助</button>
    </>
  ),
}))
vi.mock('@/components/media/image-creations/creation-version-detail', () => ({
  CreationVersionDetail: () => null,
}))
vi.mock('@/components/media/image-creations/creation-library', () => ({
  CreationLibrary: () => <div aria-label="创作记录列表" />,
}))
vi.mock('@/pages/tools/image-generator/components/creations/creations', () => ({
  ImageToolCreations: () => null,
}))
vi.mock('@/pages/tools/product-set/components/examples', () => ({ ProductExamples: () => null }))

const user: User = {
  id: 'gallery-user',
  email: 'gallery@example.test',
  role: 'user',
  disabled: false,
  version: 1,
  emailVerified: true,
  createdAt: '2026-11-09T00:00:00Z',
}
const template: ImageTemplate = {
  id: 'custom-set',
  revision: 'published-1',
  name: '极简家居套图',
  category: 'ecommerce',
  productTool: 'product-set',
  prompt: '',
  previewUrl: '/set.png',
}
let root: Root
let host: HTMLDivElement
let client: QueryClient

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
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
  state.editor = {
    raw: {
      prompt: '',
      count: 1,
      creation: { id: 'new-creation', templateId: 'free', templateRevision: 'free-v1' },
    },
    references: { assets: [] },
    styleReference: { assets: [] },
    draft: { ready: true, dirty: false },
    templates: { data: { templates: [template] }, isPending: false },
    submission: {},
    busy: false,
    newCreation: vi.fn<ImageCreationEditor['newCreation']>(),
    applyTemplate: vi.fn<ImageCreationEditor['applyTemplate']>((value) => {
      state.editor.raw.creation = {
        ...state.editor.raw.creation!,
        templateId: value.id,
        templateRevision: value.revision,
      }
    }),
  } as unknown as ImageCreationEditor
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['teams', user.id, 'scopes'], {
    scopes: [{ id: `personal:${user.id}`, permissions: { write: true }, resourcesAvailable: true }],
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
async function render(initialTemplate?: 'product-set') {
  const routeTree = createRootRoute({
    component: () => <ImageGeneratorPage user={user} initialTemplate={initialTemplate} />,
  })
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
}
async function click(label: string) {
  const buttons = Array.from(
    (
      document.querySelector('[role="dialog"][data-state="open"]') ?? host
    ).querySelectorAll<HTMLButtonElement>('button'),
  )
  const button =
    buttons.find((item) => item.getAttribute('aria-label') === label) ??
    buttons.find((item) => item.textContent === label)!
  await act(async () => button.click())
}
const panel = () => host.querySelector<HTMLElement>('aside[aria-label="图片创作参数"]')

it('keeps the content tabs beside the editor and defaults to works', async () => {
  await render()
  const originalPanel = panel()
  expect(originalPanel).not.toBeNull()
  expect(state.editor.raw.creation?.templateId).toBe('free')
  expect(state.editor.raw.count).toBe(1)
  expect(
    [...host.querySelectorAll('[aria-label="图片工作区"] [role="tab"]')].map((item) =>
      item.getAttribute('aria-label'),
    ),
  ).toEqual(['作品', '模板', 'Academy'])
  expect(host.querySelector('[aria-label="创作记录列表"]')?.closest('[hidden]')).toBeNull()
  expect(host.querySelector('[aria-label="模板广场"]')?.closest('[hidden]')).not.toBeNull()
  await click('模板')
  await click('电商')
  expect(state.editor.newCreation).not.toHaveBeenCalled()
  await click('复刻模板：极简家居套图')
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('复刻 · 极简家居套图')
  expect(state.editor.newCreation).not.toHaveBeenCalled()
  await click('关闭复刻')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
  expect(panel()).toBe(originalPanel)
  expect(host.querySelector('[aria-label="模板广场"]')?.closest('[hidden]')).toBeNull()
  expect(host.textContent).not.toContain('继续编辑')
  await click('作品')
  expect(host.querySelector('[aria-label="创作记录列表"]')?.closest('[hidden]')).toBeNull()
  await click('模板')
  expect(panel()).toBe(originalPanel)
  const selected = host.querySelector('[aria-label="模板分类"] [aria-pressed="true"]')
  expect(selected?.textContent).toBe('电商')
  expect(host.querySelector('[aria-label="电商模板类型"]')).toBeNull()
  expect(state.editor.newCreation).not.toHaveBeenCalled()
})

it('starts the selected template immediately when a draft is open', async () => {
  state.editor.raw.prompt = '未提交的草稿'
  await render()
  await click('更换模板')
  await click('使用模板：极简家居套图')
  expect(state.editor.newCreation).toHaveBeenCalledExactlyOnceWith(template.id)
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
})

it('reopens the same published template without resetting its custom settings', async () => {
  state.editor.raw.creation!.templateId = template.id
  state.editor.raw.creation!.templateRevision = template.revision
  state.editor.raw.count = 3
  const confirm = vi.spyOn(window, 'confirm')
  await render()
  await click('更换模板')
  await click('使用模板：极简家居套图')
  expect(state.editor.newCreation).not.toHaveBeenCalled()
  expect(confirm).not.toHaveBeenCalled()
  expect(state.editor.raw.count).toBe(3)
  expect(panel()).not.toBeNull()
})

it('keeps the same configuration panel mounted while browsing the existing creation library', async () => {
  await render('product-set')
  expect(host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label')).toBe(
    '生成历史',
  )
  const originalPanel = panel()
  expect(originalPanel).not.toBeNull()
  expect(host.querySelector('[aria-label="创作记录列表"]')?.closest('[hidden]')).toBeNull()
  expect(host.querySelector('[role="tab"][aria-label="Academy"]')).toBeNull()
  await click('模板')
  await click('图片生成器帮助')
  expect(
    host.querySelector('[role="tab"][aria-label="Academy"]')?.getAttribute('aria-selected'),
  ).toBe('true')
  expect(panel()).toBe(originalPanel)
  await click('生成历史')
  expect(panel()).toBe(originalPanel)
})

it('opens the left template picker over works and applies a template without replacing the editor', async () => {
  await render()
  const originalPanel = panel()
  await click('更换模板')
  const picker = document.querySelector('[role="dialog"]')!
  expect(picker).not.toBeNull()
  expect(host.querySelector('[aria-label="创作记录列表"]')?.closest('[hidden]')).toBeNull()
  const useTemplate = picker.querySelector<HTMLButtonElement>(
    '[aria-label="使用模板：极简家居套图"]',
  )!
  await act(async () => useTemplate.click())
  expect(state.editor.newCreation).toHaveBeenCalledExactlyOnceWith(template.id)
  expect(panel()).toBe(originalPanel)
  expect(host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label')).toBe(
    '作品',
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})
