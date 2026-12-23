// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { EditorContext } from '@/pages/canvas/components/context'
import { DirectorScenePrompt } from '@/pages/canvas/director/components/conversation/scene-prompt'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import type { DirectorGenerationController } from '@/pages/canvas/director/hooks/use-director-generation'
import type { DirectorConversationTurn } from '@/types/director'

afterEach(() => vi.unstubAllGlobals())

async function fixture() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const editor = createCanvasEditor()
  editor.commands.add('director', { x: 0, y: 0 })
  const node = editor.read().nodes[0]
  const turn = {
    run: { id: 'run', requestId: 'request', status: 'running', phase: 'thinking' },
    messages: [{ id: 1, role: 'user', content: { text: '搭建场景' } }],
    steps: [],
  } as unknown as DirectorConversationTurn
  const controller = {
    node,
    chatOpen: true,
    running: true,
    activeTurn: turn,
    turns: [turn],
    busy: false,
    canSend: false,
    models: [],
    catalog: { data: { available: true } },
    conversation: { data: { turns: [turn] } },
    setChatOpen: vi.fn<DirectorGenerationController['setChatOpen']>(),
    setDraft: vi.fn<DirectorGenerationController['setDraft']>(),
    stop: vi.fn<DirectorGenerationController['stop']>(),
    submit: vi.fn<DirectorGenerationController['submit']>(),
  } as unknown as DirectorGenerationController
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const render = () =>
    act(async () =>
      root.render(
        <EditorContext value={editor}>
          <DirectorScenePrompt controller={controller} container={host} />
        </EditorContext>,
      ),
    )
  await render()
  return {
    host,
    editor,
    controller,
    render,
    close: async () => {
      await act(async () => root.unmount())
      host.remove()
    },
  }
}

it('stops only from the composer, preserves the draft, and restores send after completion', async () => {
  const f = await fixture()
  const { host, controller: c } = f
  try {
    const form = host.querySelector('form')!
    const stop = form.querySelector<HTMLButtonElement>('button[aria-label="停止"]')!
    expect(stop.disabled).toBe(false)
    expect(host.querySelector('[data-director-turn] button[aria-label^="停止"]')).toBeNull()
    const input = form.querySelector('textarea')!
    expect(input.disabled).toBe(false)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        '下一轮草稿',
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(c.setDraft).toHaveBeenCalledWith('下一轮草稿')
    expect(c.submit).not.toHaveBeenCalled()
    expect(c.stop).not.toHaveBeenCalled()
    c.node = { ...c.node, data: { ...c.node.data, prompt: '下一轮草稿' } }
    await f.render()
    await act(async () => stop.click())
    expect(c.stop).toHaveBeenCalledOnce()
    c.activeTurn!.run.stopRequested = true
    await f.render()
    const stopping = form.querySelector<HTMLButtonElement>('button[aria-label="停止中"]')!
    expect(stopping.disabled).toBe(true)
    await act(async () => stopping.click())
    expect(c.stop).toHaveBeenCalledOnce()
    c.activeTurn!.run.status = 'cancelled'
    c.running = false
    c.activeTurn = undefined
    c.canSend = true
    c.model = { id: 'model', name: '模型' } as NonNullable<typeof c.model>
    await f.render()
    expect(input.value).toBe('下一轮草稿')
    const send = form.querySelector<HTMLButtonElement>('button[aria-label="发送创作要求"]')!
    expect(send.disabled).toBe(false)
    await act(async () => send.click())
    expect(c.submit).toHaveBeenCalledOnce()
  } finally {
    await f.close()
  }
})

it.each(['readonly', 'busy'] as const)('prevents stopping when %s', async (state) => {
  const f = await fixture()
  try {
    if (state === 'readonly') f.editor.session.setState({ writable: false })
    else f.controller.busy = true
    await f.render()
    const stop = f.host.querySelector<HTMLButtonElement>('form button[aria-label="停止中"]')!
    expect(stop.disabled).toBe(true)
    await act(async () => stop.click())
    expect(f.controller.stop).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})

it('keeps history, draft and stop in one surface while collapsing and expanding', async () => {
  const f = await fixture()
  try {
    const surface = f.host.querySelector('[data-agent-panel]')!
    const input = surface.querySelector('textarea')!
    f.controller.node = {
      ...f.controller.node,
      data: { ...f.controller.node.data, prompt: '保留草稿' },
    }
    f.controller.chatOpen = false
    await f.render()
    expect(surface.querySelector('textarea')).toBe(input)
    expect(input.value).toBe('保留草稿')
    expect(
      surface.querySelector('[aria-label="导演台对话记录"]')?.closest('[inert]'),
    ).not.toBeNull()
    const stop = surface.querySelector<HTMLButtonElement>('button[aria-label="停止"]')!
    expect(stop.disabled).toBe(false)
    await act(async () => stop.click())
    expect(f.controller.stop).toHaveBeenCalledOnce()
    f.controller.chatOpen = true
    await f.render()
    expect(surface.querySelector('textarea')).toBe(input)
    expect(input.value).toBe('保留草稿')
    expect(surface.querySelector('[aria-label="导演台对话记录"]')?.closest('[inert]')).toBeNull()
  } finally {
    await f.close()
  }
})

it('opens director skills and object references from the composer without sending a run', async () => {
  const f = await fixture()
  try {
    const input = f.host.querySelector('textarea')!
    const press = async (target: Element, key: string) => {
      await act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      })
    }
    f.controller.node = {
      ...f.controller.node,
      data: { ...f.controller.node.data, prompt: '请保留机位' },
    }
    await f.render()
    await press(input, '/')
    const options = Array.from(f.host.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    expect(options.map((option) => option.textContent)).toEqual([
      '3D搭景',
      '3D预演',
      '角色姿势',
      '角色动作',
    ])
    await press(options[2], 'Enter')
    expect(f.controller.setDraft).toHaveBeenCalledWith('角色姿势：请保留机位')
    await press(input, '@')
    const object = f.controller.node.data.director!.project.objects[0]
    const reference = Array.from(f.host.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
      (item) => item.textContent === object.name,
    )
    expect(reference).toBeDefined()
    await press(reference!, 'Enter')
    expect(f.controller.setDraft).toHaveBeenCalledWith(
      expect.stringContaining(`@${object.name}[${object.id}]`),
    )
    expect(f.controller.submit).not.toHaveBeenCalled()
  } finally {
    await f.close()
  }
})
