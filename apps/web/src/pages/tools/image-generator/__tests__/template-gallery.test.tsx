// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TemplateGallery } from '@/pages/tools/image-generator/components/templates/template-gallery'
import type { ImageTemplate } from '@opengencanvas/client/types/image-creations'

const templates: ImageTemplate[] = [
  {
    id: 'set-a',
    name: '极简家居套图',
    category: 'ecommerce',
    productTool: 'product-set',
    revision: 'a',
    prompt: '',
    previewUrl: '/a.png',
  },
  {
    id: 'set-b',
    name: '数码科技套图',
    category: 'ecommerce',
    productTool: 'product-set',
    revision: 'b',
    prompt: '',
    previewUrl: '/b.png',
  },
  {
    id: 'detail',
    name: '护肤品详情页',
    category: 'ecommerce',
    productTool: 'detail-page',
    revision: 'c',
    prompt: '',
    previewUrl: '/c.png',
  },
  {
    id: 'scene',
    name: '自然窗光',
    category: 'ecommerce',
    revision: 'd',
    prompt: '',
    previewUrl: '/d.png',
  },
  {
    id: 'poster',
    name: '展览海报',
    category: 'poster',
    revision: 'e',
    prompt: '',
    previewUrl: '/e.png',
  },
]
let host: HTMLDivElement
let root: Root
const onSelect = vi.fn<(template: ImageTemplate) => void>()
const onExamples = vi.fn<(template: ImageTemplate) => void>()
const onReload = vi.fn<() => void>()

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.clearAllMocks()
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
async function render(search = '', disabled = false, error?: string) {
  await act(async () =>
    root.render(
      <TemplateGallery
        templates={templates}
        search={search}
        loading={false}
        disabled={disabled}
        error={error}
        onSelect={onSelect}
        onExamples={onExamples}
        onReload={onReload}
      />,
    ),
  )
}
async function choose(group: string, name: string) {
  const button = Array.from(
    host.querySelectorAll<HTMLButtonElement>(`[aria-label="${group}"] button`),
  ).find((item) => item.textContent === name)!
  await act(async () => button.click())
}
const names = () =>
  Array.from(host.querySelectorAll('article > div > span')).map((item) => item.textContent)

it('filters published templates by category and search, then selects the card directly', async () => {
  await render()
  await choose('模板分类', '电商')
  expect(names()).toEqual(['极简家居套图', '数码科技套图', '护肤品详情页', '自然窗光'])
  expect(host.querySelector('[aria-label="电商模板类型"]')).toBeNull()
  await render('科技')
  expect(names()).toEqual(['数码科技套图'])
  expect(onSelect).not.toHaveBeenCalled()
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="使用模板：数码科技套图"]')!.click(),
  )
  expect(onSelect).toHaveBeenCalledWith(templates[1])
})

it('shows all cards within the selected category without another type group', async () => {
  await render()
  await choose('模板分类', '电商')
  expect(names()).toHaveLength(4)
  await choose('模板分类', '海报')
  expect(names()).toEqual(['展览海报'])
  expect(host.querySelector('[aria-label="电商模板类型"]')).toBeNull()
  await choose('模板分类', '电商')
  expect(names()).toHaveLength(4)
  expect(names()).toContain('自然窗光')
  expect(host.querySelector('[aria-label="电商模板类型"]')).toBeNull()
})

it('keeps filtering available while template activation is locked and retries catalogue errors explicitly', async () => {
  await render('', true, '读取模板失败')
  await choose('模板分类', '电商')
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="使用模板：极简家居套图"]')!.click(),
  )
  expect(onSelect).not.toHaveBeenCalled()
  const retry = Array.from(host.querySelectorAll('button')).find(
    (item) => item.textContent === '重新读取',
  )!
  await act(async () => retry.click())
  expect(onReload).toHaveBeenCalledOnce()
})
