// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentCatalog, AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { AgentComposerControls } from '@/pages/agent/components/composer/agent-composer-controls'

vi.mock('@/pages/agent/hooks/use-agent-media', () => ({ useAgentMediaModels: () => ({}) }))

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
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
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
  const [open, setOpen] = useState(false)
  const [id, setId] = useState(locked ? 'two' : 'one')
  const [media, setMedia] = useState<AgentMediaOptions>({ permissionMode: 'manual' })
  return (
    <AgentComposerControls
      userId="fixture"
      home={home}
      disabled={disabled}
      chatModelLocked={locked}
      chatModels={catalog}
      chatMenuOpen={open}
      onChatMenuOpenChange={setOpen}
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
const trigger = () => host.querySelector<HTMLButtonElement>('[aria-label^="对话模型"]')!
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
  expect(trigger().textContent).toBe('自有模型 · 01')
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
  expect(trigger().textContent).toBe('自有模型 · 02')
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

it('keeps the model read-only in an existing session while leaving its reasoning control available', async () => {
  await act(async () => root.render(<Composer locked />))
  expect(trigger()).toBeNull()
  expect(host.querySelector('[aria-label="本会话对话模型：自有模型 · 02"]')).not.toBeNull()
  expect(host.querySelector('[aria-label="思考强度：极低"]')).not.toBeNull()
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
      if (
        this.parentElement?.getAttribute('role') === 'dialog' &&
        this.getAttribute('role') !== 'listbox'
      )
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
    expect(slider()).not.toBeNull()
    await move('one', 530, 155)
    expect(slider()).not.toBeNull()
    await move('one', 530, 164)
    expect(slider()).toBeNull()
    expect(select).not.toHaveBeenCalled()
  } finally {
    rect.mockRestore()
  }
})
