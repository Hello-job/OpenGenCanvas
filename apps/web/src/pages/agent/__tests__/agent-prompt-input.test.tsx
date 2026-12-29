import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
// @vitest-environment jsdom
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type * as Router from '@tanstack/react-router'
import type { Editor } from '@tiptap/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AgentPromptInput } from '@/pages/agent/components/composer/agent-prompt-input'
import { SkillPicker } from '@/pages/agent/components/composer/skill-picker'
import type { AgentPromptPart, CreativeSkill } from '@opengencanvas/client/types/agent'
import { uploadAgentImage } from '@/services/api/image-assets'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

vi.mock('@/services/api/image-assets', () => ({
  uploadAgentImage: vi.fn<typeof uploadAgentImage>(),
}))

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  Link: ({ to, children, ...props }: ComponentProps<'a'> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}))

let host: HTMLDivElement
let root: Root
let client: QueryClient
const changed = vi.fn<(parts: AgentPromptPart[]) => void>()
const submitted = vi.fn<() => void>()
const skill: CreativeSkill = {
  id: 'test-skill',
  name: '技能',
  revision: 'one',
  description: '测试技能',
  placeholder: '描述你想创作的内容',
  output: 'text-draft',
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.clearAllMocks()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  HTMLElement.prototype.scrollIntoView = vi.fn<() => void>()
  Range.prototype.getClientRects = () => Object.assign([], { item: () => null })
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  client.clear()
  vi.unstubAllGlobals()
})

async function render(
  text: string,
  skillName?: string,
  overrides: Partial<ComponentProps<typeof AgentPromptInput>> = {},
) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AgentPromptInput
            userId="ime-test"
            text={text}
            skill={skillName ? { ...skill, name: skillName } : undefined}
            maxImages={4}
            documentLimits={{ count: 10, singleMB: 20, totalMB: 50 }}
            imageLimitMessage="最多 4 张图片"
            onImageOrderChange={() => {}}
            onPartsChange={changed}
            onSkillChange={() => {}}
            onBusyChange={() => {}}
            disabled={false}
            placeholder="创作要求"
            submitDisabled={false}
            loading={false}
            stopDisabled={false}
            onStop={() => {}}
            onSubmit={submitted}
            leadingAction={null}
            {...overrides}
          />
        </ToastProvider>
      </QueryClientProvider>,
    ),
  )
}

function current() {
  // Tiptap attaches its actual Editor instance to the editable DOM element.
  return (
    host.querySelector('[role="textbox"][aria-label="创作要求"]') as HTMLDivElement & {
      editor: Editor
    }
  ).editor
}

async function pasteImage(file: File, itemsOnly = false) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files: itemsOnly ? [] : [file],
      items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
      getData: () => '',
    },
  })
  await act(async () => current().view.dom.dispatchEvent(event))
  return event
}

it.each([false, true])(
  'uploads a pasted image once and inserts its reference (items only: %s)',
  async (itemsOnly) => {
    const id = 'aaaaaaaa-0000-4000-8000-000000000001'
    vi.mocked(uploadAgentImage).mockResolvedValueOnce({ id } as ImageAsset)
    const busyChanged = vi.fn<(busy: boolean) => void>()
    await render('正文', undefined, { onBusyChange: busyChanged })
    await act(async () => current().commands.setTextSelection(2))
    const file = new File(['image'], 'pasted.png', { type: 'image/png' })
    const event = await pasteImage(file, itemsOnly)
    expect(event.defaultPrevented).toBe(true)
    expect(uploadAgentImage).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      file,
      expect.any(AbortSignal),
    )
    expect(changed).toHaveBeenLastCalledWith([
      { type: 'text', text: '正' },
      { type: 'image', assetId: id },
      { type: 'text', text: ' 文' },
    ])
    expect(current().view.dom.querySelector('[data-type="agentImage"]')).not.toBeNull()
    expect(busyChanged.mock.calls).toEqual([[true], [false]])
    expect(submitted).not.toHaveBeenCalled()
  },
)

it.each([{ disabled: true }, { maxImages: 0 }])(
  'does not upload clipboard images when unavailable: %j',
  async (overrides) => {
    await render('保留正文', undefined, overrides)
    await pasteImage(new File(['image'], 'pasted.png', { type: 'image/png' }))
    expect(uploadAgentImage).not.toHaveBeenCalled()
    expect(current().getText()).toBe('保留正文')
    expect(changed).not.toHaveBeenCalled()
  },
)

it('publishes an uploaded image after the parent unlocks the composer', async () => {
  const id = 'aaaaaaaa-0000-4000-8000-000000000002'
  let finish!: (asset: ImageAsset) => void
  vi.mocked(uploadAgentImage).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  await render('正文')
  await pasteImage(new File(['image'], 'pasted.png', { type: 'image/png' }))
  await render('正文', undefined, { disabled: true })
  await act(async () => finish({ id } as ImageAsset))
  expect(changed).not.toHaveBeenCalled()
  await render('正文')
  expect(changed).toHaveBeenCalledOnce()
  expect(changed.mock.calls[0][0]).toContainEqual({ type: 'image', assetId: id })
  await render('正文')
  expect(changed).toHaveBeenCalledOnce()
})

it('keeps ordinary text paste working', async () => {
  await render('')
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files: [],
      items: [],
      getData: (type: string) => (type === 'text/plain' ? '粘贴文字' : ''),
    },
  })
  await act(async () => current().view.dom.dispatchEvent(event))
  expect(current().getText()).toBe('粘贴文字')
  expect(uploadAgentImage).not.toHaveBeenCalled()
})

async function composition(type: 'compositionstart' | 'compositionend', data = '') {
  await act(async () =>
    current().view.dom.dispatchEvent(new CompositionEvent(type, { data, bubbles: true })),
  )
}

it('preserves an active IME document while background renders still contain an older draft', async () => {
  await render('已有内容 ')
  const editor = current()
  await composition('compositionstart')
  await act(async () => editor.commands.insertContentAt(editor.state.doc.content.size - 1, 'ni'))
  expect(editor.view.composing).toBe(true)
  const composingParagraph = editor.view.dom.querySelector('p')
  for (let refresh = 0; refresh < 3; refresh++) await render('已有内容 ')
  expect(editor.getText()).toBe('已有内容 ni')
  expect(editor.view.dom.querySelector('p')).toBe(composingParagraph)
  expect(editor.view.composing).toBe(true)
  await composition('compositionend', '你')
  await act(async () => editor.commands.insertContentAt({ from: 6, to: 8 }, '你'))
  await render('已有内容 你')
  expect(editor.getText()).toBe('已有内容 你')
  expect(submitted).not.toHaveBeenCalled()
})

it('does not replace skill metadata during composition, then synchronizes it after commit', async () => {
  await render('正文', '旧名称')
  const editor = current()
  await composition('compositionstart')
  await render('正文', '新名称')
  expect(editor.state.doc.firstChild?.firstChild?.attrs.label).toBe('旧名称')
  await composition('compositionend')
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  expect(editor.state.doc.firstChild?.firstChild?.attrs.label).toBe('新名称')
})

it('publishes only the committed document after composing text is deleted', async () => {
  await render('已有内容 ')
  const editor = current()
  const paragraph = editor.view.dom.querySelector('p')
  await composition('compositionstart')
  await act(async () => editor.commands.insertContentAt(6, 'nihao'))
  await act(async () => editor.commands.deleteRange({ from: 8, to: 11 }))
  expect(editor.getText()).toBe('已有内容 ni')
  expect(changed).not.toHaveBeenCalled()
  await render('已有内容 ')
  expect(editor.view.dom.querySelector('p')).toBe(paragraph)
  await act(async () => editor.commands.insertContentAt({ from: 6, to: 8 }, '你'))
  await composition('compositionend', '你')
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  expect(changed).toHaveBeenCalledExactlyOnceWith([{ type: 'text', text: '已有内容 你' }])
  await render('已有内容 你')
  expect(editor.view.dom.querySelector('p')).toBe(paragraph)
})

it('does not dispatch a no-op Backspace over DOM changes still owned by the IME', async () => {
  await render('nihao')
  const editor = current()
  await composition('compositionstart')
  const transaction = vi.fn<() => void>()
  editor.on('transaction', transaction)
  await act(async () => {
    const text = editor.view.dom.querySelector('p')!.firstChild as Text
    text.data = 'ni'
    document.getSelection()!.collapse(text, 2)
    // ProseMirror's DOM reader probes the keymap when a native mutation looks like Backspace.
    editor.view.someProp('handleKeyDown', (handler) =>
      handler(editor.view, new KeyboardEvent('keydown', { key: 'Backspace', keyCode: 8 })),
    )
    expect(editor.view.dom.textContent).toBe('ni')
    expect(transaction).not.toHaveBeenCalled()
  })
  expect(editor.getText()).toBe('ni')
})

it('does not reconfigure the editor view on parent echoes or background renders', async () => {
  await render('正文', undefined, { disabled: true })
  const editor = current()
  await render('正文')
  const options = vi.spyOn(editor, 'setOptions')
  const replace = vi.spyOn(editor.commands, 'setContent')
  await act(async () => editor.commands.insertContentAt(3, 'a'))
  await render('正文a')
  await render('正文a')
  expect(options).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalled()
})

it('defers an external draft replacement until composition ends', async () => {
  await render('原文')
  const editor = current()
  await composition('compositionstart')
  await act(async () => editor.commands.insertContentAt(3, 'ni'))
  await render('恢复的草稿')
  expect(editor.getText()).toBe('原文ni')
  await composition('compositionend')
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  expect(editor.getText()).toBe('恢复的草稿')
  expect(changed).not.toHaveBeenCalled()
})

it.each([true, false])('shows the skill hint outside the empty draft (home: %s)', async (home) => {
  await render('', undefined, { home })
  await render('', skill.name, { home })
  const editor = current()
  const hint = () => editor.view.dom.querySelector<HTMLElement>('[data-skill-placeholder]')
  expect(hint()?.dataset.skillPlaceholder).toBe(skill.placeholder)
  expect(editor.getText()).toBe('')
  expect(editor.getHTML()).not.toContain(skill.placeholder)
  expect(changed).not.toHaveBeenCalled()
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)

  await act(async () => editor.commands.insertContent('产品广告'))
  expect(hint()).toBeNull()
  expect(changed).toHaveBeenLastCalledWith([{ type: 'text', text: '产品广告' }])
  await act(async () => editor.commands.deleteRange({ from: 2, to: editor.state.selection.from }))
  expect(hint()?.dataset.skillPlaceholder).toBe(skill.placeholder)
  expect(changed).toHaveBeenLastCalledWith([])
  await render('', undefined, { home })
  expect(hint()).toBeNull()
})

it('restores the hint when undo brings back the only skill token', async () => {
  await render('', skill.name)
  const editor = current()
  await act(async () => editor.commands.deleteRange({ from: 1, to: 2 }))
  await render('')
  await act(async () => editor.commands.undo())
  await render('', skill.name)
  expect(editor.view.dom.querySelector('[data-skill-placeholder]')).not.toBeNull()
  expect(editor.getText()).toBe('')
  expect(changed).not.toHaveBeenCalled()
})

it('places the caret after real text restored with a skill', async () => {
  await render('')
  await render('创作要求', skill.name)
  const editor = current()
  await act(async () => editor.commands.insertContent('补充'))
  expect(editor.state.doc.firstChild?.firstChild?.type.name).toBe('agentSkill')
  expect(editor.getText()).toBe('创作要求补充')
})

it('returns the browser caret to the right of the skill when the picker closes', async () => {
  const select = vi.fn<(id: string) => void>()
  const picker = (open: boolean) => (
    <SkillPicker
      home={false}
      skills={[skill]}
      value={open ? '' : skill.id}
      onChange={select}
      open={open}
      onOpenChange={() => {}}
      onStyleChange={() => {}}
      disabled={false}
    />
  )
  await render('')
  const editor = current()
  await act(async () => editor.view.focus())
  await render('', undefined, { leadingAction: picker(true) })
  // Commit the controlled picker change before the focus frame, just as the workspace does.
  act(() => document.querySelector<HTMLButtonElement>('[role="option"]')!.click())
  await render('', skill.name, { leadingAction: picker(false) })
  await act(async () => new Promise(requestAnimationFrame))
  expect(select).toHaveBeenCalledWith(skill.id)
  expect(editor.view.hasFocus()).toBe(true)
  const selection = document.getSelection()!
  expect(editor.view.posAtDOM(selection.anchorNode!, selection.anchorOffset)).toBe(2)
})

it('updates skills in place without replacing text or breaking reference history', async () => {
  await render('正文')
  const editor = current()
  const paragraph = editor.view.dom.querySelector('p')
  const skillChanged = vi.fn<(id: string) => void>()
  await render('正文', '技能', { onSkillChange: skillChanged })
  expect(editor.getText()).toBe('正文')
  expect(editor.view.dom.querySelector('p')).toBe(paragraph)
  expect(editor.state.doc.firstChild?.firstChild?.attrs.id).toBe('test-skill')
  await act(async () => editor.commands.undo())
  expect(skillChanged).toHaveBeenLastCalledWith('')
  await render('正文', undefined, { onSkillChange: skillChanged })
  await act(async () => editor.commands.redo())
  expect(skillChanged).toHaveBeenLastCalledWith('test-skill')
  expect(changed).not.toHaveBeenCalled()
})

it('rejects excess references before changing the document or publishing a draft', async () => {
  await render('保留正文', undefined, { maxImages: 0 })
  const editor = current()
  const before = editor.state.doc
  await act(async () =>
    editor.commands.insertContentAt(2, {
      type: 'agentImage',
      attrs: { id: 'aaaaaaaa-0000-4000-8000-000000000001' },
    }),
  )
  expect(editor.state.doc).toBe(before)
  expect(changed).not.toHaveBeenCalled()
  expect(host.querySelector('[role="alert"]')).toBeNull()
  expect(document.querySelector('ol[aria-label="通知"]')?.textContent).toBe('最多 4 张图片')
})

it('keeps the @ picker from stealing focus while IME is composing', async () => {
  await render('')
  await composition('compositionstart')
  await act(async () => current().commands.insertContent('@ni'))
  expect(host.querySelector('[aria-label="搜索引用资源"]')).toBeNull()
  expect(document.querySelector('[aria-label="搜索引用资源"]')).toBeNull()
})

it('ignores IME confirmation keys without suppressing the later deliberate Enter', async () => {
  await render('你好')
  const editor = current()
  const handler = editor.options.editorProps?.handleKeyDown
  expect(handler).toBeDefined()
  await act(async () =>
    handler!.call(
      editor.view,
      editor.view,
      new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 }),
    ),
  )
  expect(submitted).not.toHaveBeenCalled()
  await act(async () =>
    handler!.call(editor.view, editor.view, new KeyboardEvent('keydown', { key: 'Enter' })),
  )
  expect(submitted).toHaveBeenCalledOnce()
})

it('still applies an intentional draft replacement outside composition', async () => {
  await render('旧内容')
  await render('新的创作要求')
  expect(current().getText()).toBe('新的创作要求')
})

it('opens apps beside the attachment menu and dismisses only the child on Escape', async () => {
  await render('保留草稿')
  const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="添加文件"]')!
  await act(async () => trigger.click())
  const parent = document.querySelector<HTMLElement>('[role="dialog"][aria-label="添加文件"]')!
  const apps = Array.from(parent.querySelectorAll('button')).find((button) =>
    button.textContent?.includes('全部应用'),
  )!
  await act(async () => apps.click())
  const child = document.querySelector<HTMLElement>('[role="dialog"][aria-label="全部应用"]')!
  expect(child).not.toBeNull()
  expect(parent.getAttribute('aria-hidden')).toBe('false')
  expect(parent.textContent).toContain('本地上传')
  expect(parent.textContent).toContain('全部应用')
  expect(parent.textContent).not.toMatch(/文档|MB/)
  expect(parent.textContent).not.toContain('管理应用')
  expect(child.textContent).toContain('飞书')
  expect(child.querySelector('a')?.getAttribute('href')).toBe('/integrations')
  await act(async () =>
    child.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  )
  expect(apps.getAttribute('aria-expanded')).toBe('false')
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  expect(current().getText()).toBe('保留草稿')
})

it('reports the document size limit only when a selected file exceeds it', async () => {
  await render('保留草稿', undefined, { documentLimits: { count: 2, singleMB: 1, totalMB: 2 } })
  const input = host.querySelector<HTMLInputElement>('input[aria-label="上传 Agent 文件"]')!
  const file = new File([new Uint8Array(1024 * 1024 + 1)], 'brief.pdf')
  Object.defineProperty(input, 'files', { value: [file] })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  expect(document.querySelector('ol[aria-label="通知"]')?.textContent).toBe('单个文档不能超过 1 MB')
  expect(current().getText()).toBe('保留草稿')
  expect(changed).not.toHaveBeenCalled()
})

it('rechecks existing files on a model change and blocks Enter without clearing the draft', async () => {
  const id = crypto.randomUUID()
  const parts: AgentPromptPart[] = [
    { type: 'text', text: '读文档' },
    { type: 'file', fileId: id },
    { type: 'file', fileId: id },
  ]
  client.setQueryData(['agent-file', 'ime-test', id], {
    id,
    name: 'brief.pdf',
    byteSize: 2 * 1024 * 1024,
  })
  const pressEnter = async () => {
    const editor = current()
    await act(async () =>
      editor.options.editorProps!.handleKeyDown!.call(
        editor.view,
        editor.view,
        new KeyboardEvent('keydown', { key: 'Enter' }),
      ),
    )
  }
  await render('读文档[file 1][file 1]', undefined, {
    parts,
    documentLimits: { count: 1, singleMB: 1, totalMB: 2 },
  })
  expect(host.textContent).toContain('单个文档不能超过 1 MB')
  await pressEnter()
  expect(submitted).not.toHaveBeenCalled()
  await render('读文档[file 1][file 1]', undefined, {
    parts,
    documentLimits: { count: 1, singleMB: 2, totalMB: 2 },
  })
  expect(host.textContent).not.toContain('单个文档不能超过')
  expect(host.textContent).toContain('brief.pdf')
  await pressEnter()
  expect(submitted).toHaveBeenCalledOnce()
})

it('opens skills only for a plain slash in an empty editor and keeps hints out of the draft', async () => {
  const onOpenSkills = vi.fn<() => void>()
  await render('', undefined, { onOpenSkills })
  expect(current().getText()).toBe('')
  const slash = async (options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: '/',
      bubbles: true,
      cancelable: true,
      ...options,
    })
    await act(async () => current().view.dom.dispatchEvent(event))
    return event.defaultPrevented
  }
  await slash({ isComposing: true })
  await slash({ metaKey: true })
  expect(onOpenSkills).not.toHaveBeenCalled()
  expect(await slash()).toBe(true)
  expect(onOpenSkills).toHaveBeenCalledTimes(1)
  await act(async () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="使用技能"]')!.click(),
  )
  expect(onOpenSkills).toHaveBeenCalledTimes(2)
  expect(changed).not.toHaveBeenCalled()
  await render('https:', undefined, { onOpenSkills })
  expect(await slash()).toBe(false)
  expect(onOpenSkills).toHaveBeenCalledTimes(2)
  expect(submitted).not.toHaveBeenCalled()
})
