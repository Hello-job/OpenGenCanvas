// @vitest-environment jsdom
import { PencilBrush } from 'fabric'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { RepaintPanel } from '@/pages/canvas/components/nodes/image/repaint/panel'
import { useRepaintController } from '@/pages/canvas/hooks/use-image-repaint-controller'

vi.mock('@/pages/canvas/hooks/use-inline-image-frame', () => ({
  useInlineImageFrame: () => ({ left: 0, top: 0, width: 640, height: 640 }),
}))

function Panel() {
  const controller = useRepaintController('/source.png', 1, false)
  return (
    <RepaintPanel
      label="重绘"
      editablePrompt
      nodeId="source"
      ratio={1}
      controller={controller}
      prompt=""
      setPrompt={() => {}}
      controls={null}
      busy={false}
      frozen={false}
      unavailable={false}
      inserted={false}
      error=""
      submitLabel="重绘"
      onClose={() => {}}
      onSubmit={() => {}}
      restoreFocus={() => {}}
    />
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(['pointerup', 'pointercancel', 'blur', 'lost release'])(
  'ends the stroke on %s and ignores subsequent hover',
  async (end) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal(
      'PointerEvent',
      class extends MouseEvent {
        pointerId = 1
        pointerType = 'mouse'
        isPrimary = true
      },
    )
    vi.stubGlobal(
      'Image',
      class {
        decode = async () => {}
      },
    )
    // Keep Fabric's real pointer listeners and path creation. jsdom lacks a 2D rendering backend.
    const context = new Proxy({} as CanvasRenderingContext2D, { get: () => () => {} })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d' ? context : null) as HTMLCanvasElement['getContext'])
    const move = vi.spyOn(PencilBrush.prototype, 'onMouseMove')
    const root = createRoot(document.createElement('div'))
    try {
      await act(async () => root.render(<Panel />))
      await act(async () => vi.dynamicImportSettled())
      const drawing = document.querySelector<HTMLCanvasElement>('canvas.upper-canvas')!
      const undo = document.querySelector<HTMLButtonElement>('[aria-label="撤销蒙版"]')!
      const pointer = (type: string, buttons: number, clientX: number) =>
        act(() => {
          drawing.dispatchEvent(
            new PointerEvent(type, { bubbles: true, buttons, clientX, clientY: 60 }),
          )
        })
      await pointer('pointermove', 0, 10)
      expect(move).not.toHaveBeenCalled()
      await pointer('pointerdown', 1, 20)
      await pointer('pointermove', 1, 40)
      expect(move).toHaveBeenCalledOnce()
      expect(undo.disabled).toBe(true)
      if (end === 'blur')
        await act(() => {
          window.dispatchEvent(new Event('blur'))
        })
      else if (end === 'lost release') await pointer('pointermove', 0, 80)
      else await pointer(end, 0, 40)
      expect(undo.disabled).toBe(false)
      await pointer('pointermove', 0, 100)
      expect(move).toHaveBeenCalledOnce()
      await act(() => undo.click())
      expect(undo.disabled).toBe(true)
    } finally {
      await act(async () => root.unmount())
    }
  },
)
