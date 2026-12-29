// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WorkbenchMediaComposer } from '@/pages/workbench/components/composer/workbench-media-composer'
import { ImageExampleGallery } from '@/pages/tools/image-generator/components/workspace/image-example-gallery'
import { builtinModels } from '@tests/fixtures/models'
import type {
  createImageToolTasks,
  uploadImageToolReference,
} from '@/lib/image-tool/services/image-tool'
import type { estimateCredits } from '@opengencanvas/client/services/api/credits'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { toolMediaQueryKey, type ToolMediaCatalog } from '@opengencanvas/client/lib/tool-media'

const api = vi.hoisted(() => ({
  create: vi.fn<typeof createImageToolTasks>(),
  upload: vi.fn<typeof uploadImageToolReference>(),
  estimate: vi.fn<typeof estimateCredits>(),
}))
vi.mock(import('@/lib/image-tool/services/image-tool'), async (original) => ({
  ...(await original()),
  createImageToolTasks: api.create,
  uploadImageToolReference: api.upload,
}))
vi.mock(import('@opengencanvas/client/services/api/credits'), async (original) => ({
  ...(await original()),
  estimateCredits: api.estimate,
}))

let host: HTMLDivElement
let root: Root
let client: QueryClient
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function render(writable: boolean, allowWide: boolean) {
  const seedream: ModelTemplate = {
    ...builtinModels[0],
    fields: builtinModels[0].fields.map((f) =>
      f.key === 'ratio' && f.kind === 'choices'
        ? {
            ...f,
            default: '1:1',
            options: f.options.filter((o) => allowWide || o.value !== '16:9'),
          }
        : f,
    ),
  }
  client.setQueryData(['image-tool-models'], { models: [builtinModels[1], seedream] })
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <WorkbenchMediaComposer
          kind="image"
          userId="tool-user"
          scopeId="personal:tool-user"
          writable={writable}
          modePicker="图片生成"
          imageExamples={(props) => <ImageExampleGallery {...props} />}
        />
      </QueryClientProvider>,
    ),
  )
}
function example(title: string) {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="试一试：${title}"]`)
  if (!button) throw new Error('missing image example')
  return button
}

it('shows the four-image reserve once next to the workbench generate button', async () => {
  vi.useFakeTimers()
  api.estimate.mockResolvedValue({ amount: '3000000', reserve: '4250000' })
  await render(true, true)
  await act(async () => example('质感人像摄影').click())
  // Flush the input debounce, then the query notification.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  const controls = host.querySelector('button[aria-label="生成图片"]')!.parentElement!
  expect(controls.querySelector('[role="status"]')?.textContent).toBe('17')
  expect(controls.querySelectorAll('.lucide-zap')).toHaveLength(1)
  expect(controls.textContent).not.toMatch(/积分|预占|合计/)
  expect(api.create).not.toHaveBeenCalled()
})

it('applies cases to the live composer and keeps the real model and resolution without auto-generating', async () => {
  await render(true, true)
  expect(host.querySelector('[aria-label="图片输出配置：1:1 · 2K"]')).toBeTruthy()
  expect(example('质感人像摄影').textContent).toContain('Seedream 4.5')
  await act(async () => example('质感人像摄影').click())
  const prompt = host.querySelector<HTMLTextAreaElement>('textarea')!
  expect(prompt.value).toContain('电影感人像')
  expect(host.querySelector('[aria-label="图片输出配置：16:9 · 2K"]')).toBeTruthy()
  await act(async () => example('设计感产品海报').click())
  expect(prompt.value).toContain('普洱茶')
  expect(prompt.value).not.toContain('电影感人像')
  expect(api.create).not.toHaveBeenCalled()
  expect(api.upload).not.toHaveBeenCalled()
})
it('keeps a model ratio that the administrator restricted and disables examples in a read-only space', async () => {
  await render(true, false)
  await act(async () => example('自然风光排版').click())
  expect(host.querySelector<HTMLTextAreaElement>('textarea')?.value).toContain('旅行杂志')
  expect(host.querySelector('[aria-label="图片输出配置：1:1 · 2K"]')).toBeTruthy()
  await render(false, false)
  expect(example('质感人像摄影').disabled).toBe(true)
  expect(host.querySelector<HTMLButtonElement>('[aria-label="生成图片"]')?.disabled).toBe(true)
})

it('uses the published workspace image while keeping its original prompt action', async () => {
  const catalog: ToolMediaCatalog = {
    version: 2,
    files: {
      'example.image-generator.portrait': {
        id: 'configured-image',
        contentType: 'image/png',
        byteSize: 128,
      },
    },
  }
  client.setQueryData(toolMediaQueryKey, catalog)
  await render(true, true)
  expect(example('质感人像摄影').querySelector('img')?.getAttribute('src')).toBe(
    '/api/v1/tool-media/example.image-generator.portrait/configured-image',
  )
  expect(example('设计感产品海报').querySelector('img')?.getAttribute('src')).toMatch(
    /^\/skill-covers\//,
  )
  await act(async () => example('质感人像摄影').click())
  expect(host.querySelector<HTMLTextAreaElement>('textarea')?.value).toContain('电影感人像')
  expect(api.create).not.toHaveBeenCalled()
})
