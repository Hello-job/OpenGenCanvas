// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { builtinModels } from '@tests/fixtures/models'
import type { AgentCatalog, AgentMediaOptions } from '@opengencanvas/client/types/agent'
import {
  PromptControls,
  type ComposerMenu,
} from '@/pages/agent/components/composer/prompt-controls'

let mediaModels: typeof builtinModels
vi.mock('@/pages/agent/hooks/use-agent-media', () => ({
  useAgentMediaModels: () => ({ isSuccess: true, data: { models: mediaModels } }),
}))

const models: AgentCatalog['models'] = [
  { id: 'one', name: '自有模型', supportsImages: false, revision: 'a', description: '基础对话' },
  {
    id: 'two',
    name: '自有模型',
    supportsImages: true,
    revision: 'b',
    allowedReasoningEfforts: ['high', 'minimal'],
    reasoningEffort: 'minimal',
    tags: ['新'],
  },
]
const select = vi.fn<(id: string, effort: AgentMediaOptions['reasoningEffort']) => void>()
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  mediaModels = []
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  select.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function Composer({
  locked = false,
  disabled = false,
  catalog = models,
  home = false,
}: {
  locked?: boolean
  disabled?: boolean
  catalog?: AgentCatalog['models']
  home?: boolean
}) {
  const [open, setOpen] = useState<ComposerMenu>(null)
  const [id, setId] = useState(locked ? 'two' : 'one')
  const [media, setMedia] = useState<AgentMediaOptions>({ permissionMode: 'manual' })
  return (
    <PromptControls
      userId="fixture"
      home={home}
      disabled={disabled}
      chatModelLocked={locked}
      chatModels={catalog}
      open={open}
      setOpen={setOpen}
      model={catalog.find((item) => item.id === id)}
      onSelectChatModel={(next, reasoningEffort) => {
        select(next, reasoningEffort)
        setId(next)
        setMedia({ ...media, reasoningEffort })
      }}
      skills={[]}
      skillId=""
      onSkillChange={() => {}}
      media={media}
      onMediaChange={setMedia}
    />
  )
}
const trigger = () =>
  host.querySelector<HTMLButtonElement>(
    'button[aria-label^="对话模型"], button[aria-label^="模型，"]',
  )!
const option = (id: string) =>
  document.querySelector<HTMLButtonElement>(`[data-listbox-id="${id}"]`)!
const slider = () => document.querySelector<HTMLElement>('[role="slider"]')
async function key(target: Element, key: string) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

it('previews the published catalog without changing selection and applies an effort to the matching model', async () => {
  await act(async () => root.render(<Composer />))
  expect(trigger().textContent).toBe('模型')
  expect(trigger().getAttribute('aria-label')).toBe('模型，对话模型：自有模型 · 01')
  expect(host.querySelector('[aria-label^="思考强度"]')).toBeNull()
  await act(async () => trigger().click())
  expect(option('one').getAttribute('aria-selected')).toBe('true')
  expect(document.body.textContent).toContain('基础对话')
  expect(slider()).toBeNull()
  await key(option('one'), 'ArrowDown')
  expect(option('two').textContent).toBe('自有模型 · 02极低新')
  expect(slider()?.getAttribute('aria-valuemax')).toBe('2')
  expect(select).not.toHaveBeenCalled()
  await key(option('two'), 'ArrowLeft')
  expect(document.activeElement).toBe(slider())
  await key(slider()!, 'End')
  expect(select).toHaveBeenLastCalledWith('two', 'high')
  expect(option('two').getAttribute('aria-selected')).toBe('true')
  expect(trigger().getAttribute('aria-label')).toBe('模型，对话模型：自有模型 · 02')
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="重置思考强度"]')!.click(),
  )
  expect(select).toHaveBeenLastCalledWith('two', 'minimal')
  await key(slider()!, 'Home')
  expect(select).toHaveBeenLastCalledWith('two', 'provider-default')
  await act(async () => option('one').click())
  expect(select).toHaveBeenLastCalledWith('one', undefined)
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
})

it('opens the same side preview for a bound model without allowing a model change', async () => {
  await act(async () => root.render(<Composer locked />))
  expect(trigger().getAttribute('aria-label')).toBe('模型，本会话对话模型：自有模型 · 02')
  await act(async () => trigger().focus())
  expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('自有模型 · 02 · 极低')
  await act(async () => trigger().click())
  expect(document.querySelector('[role="listbox"]')).toBeNull()
  expect(option('one')).toBeNull()
  expect(option('two').textContent).toContain('会话已绑定')
  expect(slider()?.closest('[data-preview-side="right"]')).not.toBeNull()
  expect(option('two').parentElement?.contains(slider())).toBe(false)
  await key(option('two'), 'ArrowRight')
  expect(document.activeElement).toBe(slider())
  await key(slider()!, 'End')
  expect(slider()?.getAttribute('aria-valuetext')).toBe('高')
  expect(option('two').textContent).toContain('高')
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="重置思考强度"]')!.click(),
  )
  expect(slider()?.getAttribute('aria-valuetext')).toBe('极低')
  expect(document.activeElement).toBe(slider())
  expect(trigger().getAttribute('aria-expanded')).toBe('true')
  expect(select).not.toHaveBeenCalled()
})

it('groups chat and media models without selecting anything when switching tabs', async () => {
  await act(async () => root.render(<Composer />))
  await act(async () => trigger().click())
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  expect(tabs.map((tab) => tab.dataset.tabsValue)).toEqual(['agent', 'image', 'video', 'audio'])
  for (const tab of tabs.slice(1)) {
    await act(async () => tab.click())
    expect(tab.getAttribute('aria-selected')).toBe('true')
    expect(option('one').closest('[hidden]')).not.toBeNull()
  }
  await act(async () => tabs[0].click())
  expect(option('one').getAttribute('aria-selected')).toBe('true')
  expect(select).not.toHaveBeenCalled()
})

it('can still edit image model choices when the chat model is locked', async () => {
  mediaModels = [builtinModels[0]]
  await act(async () => root.render(<Composer locked />))
  await act(async () => trigger().click())
  const imageTab = document.querySelector<HTMLButtonElement>('[data-tabs-value="image"]')!
  await act(async () => imageTab.click())
  expect(slider()).toBeNull()
  const image = document.querySelector<HTMLButtonElement>(
    '[role="tabpanel"]:not([hidden]) button[aria-pressed]',
  )!
  expect(image.getAttribute('aria-pressed')).toBe('false')
  await act(async () => image.click())
  expect(image.getAttribute('aria-pressed')).toBe('true')
  expect(imageTab.textContent).toContain('图片 1')
  await act(async () => image.click())
  expect(image.getAttribute('aria-pressed')).toBe('false')
  expect(select).not.toHaveBeenCalled()
})

it('shows just the short toolbar labels and keeps the permission choice in sync', async () => {
  await act(async () => root.render(<Composer />))
  expect(host.textContent).toBe('模型技能询问')
  for (const name of ['模型，对话模型：自有模型 · 01', '选择技能', '执行权限：询问']) {
    expect(host.querySelector(`button[aria-label="${name}"] svg`)).not.toBeNull()
  }
  const mode = host.querySelector<HTMLButtonElement>('[aria-label="执行权限：询问"]')!
  const manual = mode.querySelector('svg')!.outerHTML
  await act(async () => mode.click())
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="false"]')!.click(),
  )
  expect(mode.getAttribute('aria-label')).toBe('执行权限：自动')
  expect(mode.querySelector('svg')!.outerHTML).not.toBe(manual)
  expect(mode.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(mode)
})

it('disables empty catalogs and busy drafts without fallback models', async () => {
  await act(async () => root.render(<Composer catalog={[]} />))
  expect(trigger().disabled).toBe(true)
  await act(async () => root.render(<Composer disabled />))
  expect(trigger().disabled).toBe(true)
  await act(async () => trigger().click())
  expect(document.querySelector('[role="listbox"]')).toBeNull()
})

it('restores a model’s unsent effort only for the same catalog revision', async () => {
  await act(async () => root.render(<Composer home />))
  expect(trigger().textContent).toBe('自有模型 · 01')
  expect(host.querySelector('[aria-label="选择技能"]')?.textContent).toBe('技能')
  await act(async () => trigger().click())
  await key(option('one'), 'ArrowDown')
  await key(slider()!, 'End')
  expect(select).toHaveBeenLastCalledWith('two', 'high')
  await act(async () => option('one').click())
  await act(async () => trigger().click())
  expect(option('two').textContent).toContain('高')
  await act(async () =>
    root.render(<Composer home catalog={[models[0], { ...models[1], revision: 'replaced' }]} />),
  )
  expect(option('two').textContent).toContain('极低')
  await act(async () => option('two').click())
  expect(select).toHaveBeenLastCalledWith('two', undefined)
})

it('keeps a diagonal pointer path to the slider open but immediately previews vertical navigation', async () => {
  const rect = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'dialog') return new DOMRect(500, 100, 256, 82)
      if (this.previousElementSibling?.getAttribute('role') === 'listbox')
        return new DOMRect(256, 64, 244, 122)
      return new DOMRect(507, 107, 242, 32)
    })
  async function move(id: string, x: number, y: number) {
    await act(async () => {
      option(id).dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }),
      )
    })
  }
  try {
    await act(async () => root.render(<Composer catalog={[models[1], models[0]]} />))
    await act(async () => trigger().click())
    await move('two', 650, 123)
    expect(slider()?.closest('[data-preview-side="left"]')).toBeTruthy()
    await move('one', 530, 155)
    expect(slider()).not.toBeNull()
    await move('one', 530, 164)
    expect(slider()).toBeNull()
    expect(select).not.toHaveBeenCalled()
  } finally {
    rect.mockRestore()
  }
})
