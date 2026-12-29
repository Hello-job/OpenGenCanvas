// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { getEcommerceConfiguration } from '@opengencanvas/client/services/api/ecommerce'
import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { planProductSet } from '@/lib/product-set/services/product-set'
import {
  createImageToolTasks,
  type getImageToolRequest,
  type uploadImageToolReference,
} from '@/lib/image-tool/services/image-tool'
import { builtinModels } from '@tests/fixtures/models'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'
import { useProductSet } from '../hooks/use-product-set'
import {
  replicaPrompt,
  replicaSearch,
  replicaSelection,
  type ReplicaPreset,
} from '../utils/replica-presets'

vi.mock('@opengencanvas/client/services/api/ecommerce', () => ({
  getEcommerceConfiguration: vi.fn<typeof getEcommerceConfiguration>(),
}))
vi.mock('@opengencanvas/client/services/api/credits', () => ({
  estimateCredits: vi.fn<typeof estimateCredits>(),
}))
vi.mock('@/lib/product-set/services/product-set', () => ({
  planProductSet: vi.fn<typeof planProductSet>(),
}))
vi.mock('@/lib/image-tool/services/image-tool', () => ({
  createImageToolTasks: vi.fn<typeof createImageToolTasks>(),
  getImageToolRequest: vi.fn<typeof getImageToolRequest>(),
  uploadImageToolReference: vi.fn<typeof uploadImageToolReference>(),
}))

const scopeId = imageToolReuse.task.scopeId
const product = imageToolReuse.references[0]
const scene = { ...product, id: '00000000-0000-4000-8000-000000000004', width: 360, height: 640 }
const tool = 'hot-seller-replicate'
const config = {
  tool,
  version: 4,
  available: true,
  reason: '',
  model: builtinModels[0],
  parameters: { resolution: '2K', ratio: '1:1' },
} as const
const clients: QueryClient[] = []
const roots: ReturnType<typeof createRoot>[] = []

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  sessionStorage.clear()
  vi.resetAllMocks()
  vi.mocked(getEcommerceConfiguration).mockResolvedValue({ tools: [config] })
  vi.mocked(planProductSet).mockImplementation(async ({ productSet, prompt }) => ({
    selection: productSet,
    revision: 'v1',
    shots: [{ kind: 'replica', name: '复刻', prompt: '计划\n' + prompt }],
  }))
  vi.mocked(estimateCredits).mockResolvedValue({
    amount: '1000000',
    reserve: '2000000',
    estimated: true,
  })
  vi.mocked(createImageToolTasks).mockImplementation(async (input) => ({
    requestId: input.requestId,
    tasks: [],
  }))
})

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  for (const client of clients.splice(0)) client.clear()
})

async function mount(preset: ReplicaPreset, writable = true) {
  const client = new QueryClient()
  const root = createRoot(document.createElement('div'))
  clients.push(client)
  roots.push(root)
  const handle = createRef<ReturnType<typeof useProductSet>>()
  function Probe() {
    const state = useProductSet('tool-user', scopeId, writable, tool, preset)
    useImperativeHandle(handle, () => state)
    return null
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
  const current = () => handle.current!
  await waitFor(() => expect(current().settings || current().configurationIssue).toBeTruthy())
  return current
}

async function waitFor(check: () => void) {
  await vi.waitFor(
    async () => {
      await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 5)))
      check()
    },
    { timeout: 3000 },
  )
}

it('ignores unsupported presets and preserves catalog provenance', () => {
  expect(replicaSearch({ scopeId, category: '营销与商品', preset: 'product-ad' })).toEqual({
    scopeId,
    category: '营销与商品',
  })
  expect(replicaSearch({ scopeId, category: '精选', preset: 'product-swap' })).toEqual({
    scopeId,
    category: '精选',
    preset: 'product-swap',
  })
  expect(replicaSearch({ scopeId, preset: 'poster-remake' }).preset).toBe('poster-remake')
})
it.each(['product-swap', 'poster-remake'] as const)(
  'keeps ordered references, task parameters and estimate in sync for %s',
  async (preset) => {
    const current = await mount(preset)
    const recipe = copy.replicas[preset]
    expect(current().issue).toBe(recipe.missing)
    await act(async () => {
      current().references.replace([product])
      current().styleReference.replace([product])
      current().setPrompt('保留右上角留白')
    })
    expect(current().issue).toBe(recipe.duplicate)
    expect(estimateCredits).not.toHaveBeenCalled()
    expect(createImageToolTasks).not.toHaveBeenCalled()
    await act(async () => current().styleReference.replace([scene]))
    await waitFor(() => expect(current().canGenerate).toBe(true))
    const prompt = replicaPrompt(preset, '保留右上角留白')
    const estimate = vi.mocked(estimateCredits).mock.calls.at(-1)![0]
    expect(estimate.input).toMatchObject({
      scopeId,
      productTool: tool,
      productToolVersion: 4,
      prompt: '计划\n' + prompt,
      inputAssetIds: [product.id, scene.id],
      parameters: { ratio: '9:16' },
    })
    expect(current().estimatedCredits).toBe('2')
    await act(async () => current().generate())
    expect(createImageToolTasks).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createImageToolTasks).mock.calls[0][0]).toMatchObject({
      requestId: estimate.mediaRequestId,
      productToolVersion: 4,
      prompt,
      scopeId,
      count: 1,
      inputAssetIds: [product.id, scene.id],
      parameters: { ratio: '9:16' },
      productSet: {
        tool,
        language: preset === 'product-swap' ? 'none' : 'zh',
        replication: 'high',
        referenceAssetId: scene.id,
      },
    })
    await act(async () =>
      current().reuse({
        count: 1,
        references: [product, scene],
        task: {
          ...imageToolReuse.task,
          templateRevision: config.model.revision,
          parameters: config.parameters,
          inputAssetIds: [product.id, scene.id],
          userPrompt: prompt,
          productSet: {
            ...replicaSelection(preset),
            referenceAssetId: scene.id,
            batchId: imageToolReuse.task.requestId,
            configurationVersion: 4,
            shot: 'replica',
            index: 1,
            total: 1,
            revision: 'v1',
          },
        },
      }),
    )
    expect(current().references.assets).toEqual([product])
    expect(current().styleReference.assets).toEqual([scene])
    expect(current().selection.referenceAssetId).toBeUndefined()
    expect(current().prompt).toBe('保留右上角留白')
    await act(async () => current().adoptPrompt(prompt))
    expect(current().prompt).toBe('保留右上角留白')
    await act(async () => {
      current().setPrompt('修改后')
    })
    expect(current().canGenerate).toBe(false)
    expect(current().estimatedCredits).toBe('')
  },
)

it('does not quote or submit a read-only scope', async () => {
  const current = await mount('product-swap', false)
  await act(async () => {
    current().references.replace([product])
    current().styleReference.replace([scene])
  })
  await act(async () => current().generate())
  expect(current().canGenerate).toBe(false)
  expect(estimateCredits).not.toHaveBeenCalled()
  expect(createImageToolTasks).not.toHaveBeenCalled()
})

it('reports an unavailable binding and never starts a plan or falls back to another model', async () => {
  vi.mocked(getEcommerceConfiguration).mockResolvedValue({
    tools: [{ ...config, available: false, reason: 'disabled', model: undefined }],
  })
  const current = await mount('poster-remake')
  expect(current().configurationIssue).toContain('停用')
  expect(current().disabled).toBe(true)
  expect(current().model).toBeUndefined()
  expect(planProductSet).not.toHaveBeenCalled()
  expect(estimateCredits).not.toHaveBeenCalled()
  expect(createImageToolTasks).not.toHaveBeenCalled()
})
