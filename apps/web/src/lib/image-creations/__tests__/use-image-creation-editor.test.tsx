// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useImageCreationEditor } from '@/lib/image-creations/hooks/use-image-creation-editor'
import type { getImageTemplates } from '@/lib/image-creations/services/image-creations'
import { getImageDraft, saveImageDraft } from '@/lib/image-creations/services/image-creations'
import type { getImageToolModels, getImageStyles } from '@/lib/image-tool/services/image-tool'
import { createImageToolTasks } from '@/lib/image-tool/services/image-tool'
import { estimateCredits } from '@openmera/client/services/api/credits'
import type { getEcommerceConfiguration } from '@openmera/client/services/api/ecommerce'
import type { useBlocker } from '@tanstack/react-router'
import { APIError } from '@openmera/client/services/api/auth'
import { builtinModels } from '@tests/fixtures/models'
import type { ImageTemplate } from '@openmera/client/types/image-creations'

vi.mock('@tanstack/react-router', () => ({ useBlocker: vi.fn<typeof useBlocker>() }))
vi.mock('@/lib/image-creations/services/image-creations', () => ({
  getImageDraft: vi.fn<typeof getImageDraft>(),
  saveImageDraft: vi.fn<typeof saveImageDraft>(),
  getImageTemplates: vi.fn<typeof getImageTemplates>(),
}))
vi.mock('@/lib/image-tool/services/image-tool', () => ({
  getImageToolModels: vi.fn<typeof getImageToolModels>(),
  getImageStyles: vi.fn<typeof getImageStyles>(),
  createImageToolTasks: vi.fn<typeof createImageToolTasks>(),
}))
vi.mock('@openmera/client/services/api/credits', () => ({
  estimateCredits: vi.fn<typeof estimateCredits>(),
}))
vi.mock('@openmera/client/services/api/ecommerce', () => ({
  getEcommerceConfiguration: vi.fn<typeof getEcommerceConfiguration>(),
}))

const userId = 'editor-user'
const scopeId = `personal:${userId}`
const template: ImageTemplate = {
  id: 'poster',
  revision: 'poster-v1',
  name: '海报',
  category: 'design',
  prompt: 'Poster',
  previewUrl: '',
}
let client: QueryClient
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.useFakeTimers()
  vi.resetAllMocks()
  sessionStorage.clear()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['image-tool-models'], { models: [builtinModels[0]] })
  client.setQueryData(['image-templates', userId], { templates: [template] })
  client.setQueryData(['ecommerce-tool-models', userId], { tools: [] })
  client.setQueryData(['image-tool-styles'], { styles: [] })
  vi.mocked(getImageDraft).mockResolvedValue({
    scopeId,
    context: 'new',
    revision: 0,
    data: null,
    references: [],
    updatedAt: '',
  })
  vi.mocked(saveImageDraft).mockImplementation(async (_scope, _context, revision, data) => ({
    scopeId,
    context: 'new',
    revision: revision + 1,
    data,
    references: [],
    updatedAt: '',
  }))
  vi.mocked(estimateCredits).mockRejectedValue(new APIError(422, 'pricing_unavailable'))
  root = createRoot(document.createElement('div'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  vi.useRealTimers()
})
async function mount(writable = true) {
  const handle = createRef<ReturnType<typeof useImageCreationEditor>>()
  function Probe() {
    const editor = useImageCreationEditor(userId, scopeId, writable, undefined)
    useImperativeHandle(handle, () => editor)
    return null
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
  return () => handle.current!
}
const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1000)
  })

it.each([403, 409, 500])(
  'keeps input editable after template autosave fails with %s, without retrying or generating',
  async (status) => {
    const current = await mount()
    await settle()
    await act(async () => current().patch({ prompt: '原始提示词' }))
    await settle()
    await settle()
    expect(current().canGenerate).toBe(true)
    vi.mocked(saveImageDraft).mockRejectedValue(new APIError(status, 'forbidden'))
    await act(async () => current().applyTemplate(template))
    await settle()
    expect(current().draft.error).toBeTruthy()
    expect(current().locked).toBe(false)
    expect(current().raw.prompt).toBe('原始提示词')
    expect(current().raw.creation?.templateId).toBe(template.id)
    const saves = vi.mocked(saveImageDraft).mock.calls.length
    const quotes = vi.mocked(estimateCredits).mock.calls.length
    await act(async () => current().patch({ prompt: '继续编辑的提示词' }))
    await settle()
    expect(current().raw.prompt).toBe('继续编辑的提示词')
    expect(current().draft.status).toBe('未保存')
    expect(current().draft.dirty).toBe(true)
    expect(current().canGenerate).toBe(false)
    await act(async () => current().generate())
    expect(createImageToolTasks).not.toHaveBeenCalled()
    expect(saveImageDraft).toHaveBeenCalledTimes(saves)
    expect(estimateCredits).toHaveBeenCalledTimes(quotes)
  },
)

it('keeps the form locked when the initial draft cannot be read', async () => {
  vi.mocked(getImageDraft).mockRejectedValue(new Error('offline'))
  const current = await mount()
  await settle()
  expect(current().locked).toBe(true)
  expect(current().canGenerate).toBe(false)
  expect(saveImageDraft).not.toHaveBeenCalled()
})

it('keeps a read-only workspace locked', async () => {
  const current = await mount(false)
  await settle()
  expect(current().locked).toBe(true)
  expect(current().canGenerate).toBe(false)
  expect(saveImageDraft).not.toHaveBeenCalled()
})
