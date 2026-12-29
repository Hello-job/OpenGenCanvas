// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PreviewTextToolbar } from '../components/preview/preview-text-toolbar'
import { ClipActionsContext, TextPreviewContext } from '../video-editor-context'
import { useVideoEditor } from '../hooks/use-video-editor'
import type { TextClip, VideoEditDocument } from '../types'

function mountToolbar() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(canvas2D, 'getContext').mockReturnValue(null)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const title: TextClip = {
    kind: 'text',
    id: 'title',
    text: 'Title',
    start: 0,
    duration: 1,
    x: 0.5,
    y: 0.5,
    fontSize: 48,
    color: '#ffffff',
  }
  const changes = vi.fn<(doc: VideoEditDocument) => void>()
  function Harness() {
    const [doc, setDoc] = useState<VideoEditDocument>({
      version: 1,
      clips: [title],
    })
    const [draft, setDraft] = useState<TextClip>()
    const session = useVideoEditor({
      value: doc,
      sources: [],
      onChange: (next) => {
        changes(next)
        setDoc(next)
      },
    })
    const clip = doc.clips[0]
    if (clip.kind !== 'text') throw new Error('Missing title')
    return (
      <ClipActionsContext.Provider value={session}>
        <TextPreviewContext.Provider value={setDraft}>
          <PreviewTextToolbar
            clip={draft ?? clip}
            frame={{ width: 640, height: 360 }}
            available={{ width: 640, height: 360 }}
            onChange={session.updateClip}
          />
        </TextPreviewContext.Provider>
      </ClipActionsContext.Provider>
    )
  }
  return {
    host,
    changes,
    render: () => act(async () => root.render(<Harness />)),
    dispose: async () => {
      await act(async () => root.unmount())
      host.remove()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    },
  }
}

it('previews toolbar color continuously and commits once against the saved color', async () => {
  const { host, changes, render, dispose } = mountToolbar()
  try {
    await render()
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Text color"]')!
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    const spectrum = document.querySelector<HTMLElement>(
      '[data-slot="dropdown-menu-content"] [role="slider"][aria-valuemax="100"]',
    )!
    spectrum.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
    Object.assign(spectrum, {
      setPointerCapture: vi.fn<(id: number) => void>(),
      hasPointerCapture: () => true,
    })
    const point = async (type: string, clientX: number) =>
      act(async () => {
        spectrum.dispatchEvent(
          Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY: 0 }), {
            pointerId: 1,
          }),
        )
      })
    await point('pointerdown', 30)
    await point('pointermove', 100)
    expect(changes).not.toHaveBeenCalled()
    expect(trigger.querySelector('span')?.style.backgroundColor).toBe('rgb(255, 0, 0)')
    await point('pointerup', 100)
    expect(changes).toHaveBeenCalledOnce()
    expect(changes.mock.calls[0][0].clips[0]).toMatchObject({
      color: '#ff0000',
    })
  } finally {
    await dispose()
  }
})

it('converts toolbar percentages to document pixels and lets line height return to Auto', async () => {
  const { host, changes, render, dispose } = mountToolbar()
  try {
    await render()
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Typography"]')!
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    const height = document.querySelector<HTMLInputElement>('input[aria-label="Line height"]')!
    const spacing = document.querySelector<HTMLInputElement>('input[aria-label="Letter spacing"]')!
    const enter = async (input: HTMLInputElement, text: string) => {
      await act(async () => {
        input.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => input.blur())
    }
    expect(height.placeholder).toBe('Auto')
    await enter(spacing, '25')
    await enter(height, '150')
    expect(changes.mock.calls.at(-1)![0].clips[0]).toMatchObject({
      letterSpacing: 12,
      lineHeight: 150,
    })
    await enter(height, '')
    expect((changes.mock.calls.at(-1)![0].clips[0] as TextClip).lineHeight).toBeUndefined()
    expect(height.placeholder).toBe('Auto')
  } finally {
    await dispose()
  }
})

it('previews typed font sizes before blur, cancels with Escape and commits once on Enter', async () => {
  const { host, changes, render, dispose } = mountToolbar()
  try {
    vi.mocked(canvas2D.getContext).mockReturnValue({
      measureText: () => ({ width: 30 }),
    } as unknown as CanvasRenderingContext2D)
    await render()
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Font size (at 1080p)"]')!
    const type = async () =>
      act(async () => {
        input.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '96')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    const key = async (key: string) =>
      act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      })
    const toolbar = host.querySelector<HTMLElement>('[role=toolbar]')!
    const top = toolbar.style.top
    await type()
    expect(toolbar.style.top).not.toBe(top)
    expect(changes).not.toHaveBeenCalled()
    await key('Escape')
    expect(toolbar.style.top).toBe(top)
    expect(input.value).toBe('48')
    await type()
    await key('Enter')
    expect(changes).toHaveBeenCalledOnce()
    expect((changes.mock.calls[0][0].clips[0] as TextClip).fontSize).toBe(96)
  } finally {
    await dispose()
  }
})

it('makes a newly chosen outline visible and exposes its width in the toolbar', async () => {
  const { host, changes, render, dispose } = mountToolbar()
  try {
    await render()
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Outline color"]')!
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    const hex = document.querySelector<HTMLInputElement>('input[aria-label$=" HEX"]')!
    await act(async () => {
      hex.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        hex,
        '#215B9E',
      )
      hex.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => hex.blur())
    expect(changes.mock.calls.at(-1)![0].clips[0]).toMatchObject({
      strokeColor: '#215b9e',
      strokeWidth: 1,
    })
    expect(
      document.querySelector<HTMLInputElement>('input[aria-label="Outline width"]')?.value,
    ).toBe('1')
  } finally {
    await dispose()
  }
})

it('dismisses a color menu on the first outside press after editing inside it', async () => {
  const { host, changes, render, dispose } = mountToolbar()
  try {
    await render()
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Text color"]')!
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    // Radix 在触发菜单的按下事件结束后才监听外部点击。
    await new Promise((resolve) => setTimeout(resolve, 0))
    const input = document.querySelector<HTMLInputElement>('input[aria-label$=" HEX"]')!
    const press = (target: Element) =>
      target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    await act(async () => {
      press(input)
      input.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        '#215B9E',
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    await act(async () => {
      press(host.querySelector('input[aria-label="Font size (at 1080p)"]')!)
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect((changes.mock.calls.at(-1)![0].clips[0] as TextClip).color).toBe('#215b9e')
  } finally {
    await dispose()
  }
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))

// Select the 2D overload, independent of the WebGPU ambient declarations.
const canvas2D: { getContext: (context: '2d') => CanvasRenderingContext2D | null } =
  HTMLCanvasElement.prototype
