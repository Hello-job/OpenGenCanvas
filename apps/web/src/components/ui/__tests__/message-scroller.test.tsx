// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { MessageScroller } from '@/components/ui/beui/message-scroller'

it('previews one entry per turn and jumps to the beginning of the chosen turn', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)

  try {
    await act(async () => {
      root.render(
        <MessageScroller navigation="rail" followOutput={false} smooth={false}>
          <section data-slot="message-turn" aria-label="第 1 轮">
            <div data-from="user">第一轮提问</div>
            <div data-from="assistant">第一轮进度</div>
            <div data-from="assistant">第一轮回复</div>
          </section>
          <section data-slot="message-turn" aria-label="第 2 轮">
            <div data-from="user">第二轮提问</div>
            <div data-from="assistant">第二轮回复</div>
          </section>
        </MessageScroller>,
      )
    })
    const viewport = host.querySelector<HTMLElement>('[aria-label="Conversation"]')!
    Object.defineProperties(viewport, {
      clientHeight: { value: 250 },
      scrollHeight: { value: 1000 },
    })
    const lastTurn = host.querySelector<HTMLElement>('[aria-label="第 2 轮"]')!
    vi.spyOn(lastTurn, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ y: 400 }))
    await act(async () => vi.advanceTimersByTimeAsync(20))

    const ticks = host.querySelectorAll<HTMLButtonElement>('[data-slot="preview-rail-item"]')
    expect([...ticks].map((tick) => tick.getAttribute('aria-label'))).toEqual([
      '跳到第 1 轮',
      '跳到第 2 轮',
    ])
    expect(ticks[0].getAttribute('aria-current')).toBe('location')
    const tickLengths = () =>
      [...ticks].map(
        (tick) =>
          tick.querySelector<HTMLElement>('[data-slot="preview-rail-tick"]')?.style.transform,
      )
    expect(tickLengths()).toEqual(['scaleX(0.25)', 'scaleX(0.25)'])

    const hover = new MouseEvent('pointerenter')
    Object.defineProperty(hover, 'pointerType', { value: 'mouse' })
    await act(async () => {
      ticks[0].dispatchEvent(hover)
      await vi.advanceTimersByTimeAsync(150)
    })
    expect(document.querySelector('[data-slot="preview-rail-title"]')?.textContent).toBe(
      '第一轮提问',
    )
    expect(document.querySelector('[data-slot="preview-rail-description"]')?.textContent).toBe(
      '第一轮回复',
    )
    expect(ticks[0].hasAttribute('aria-describedby')).toBe(true)

    const leave = new MouseEvent('pointerleave', { clientX: 1, clientY: 1 })
    Object.defineProperty(leave, 'pointerType', { value: 'mouse' })
    await act(async () => ticks[0].dispatchEvent(leave))
    expect(ticks[0].hasAttribute('aria-describedby')).toBe(false)

    await act(async () => ticks[1].click())
    expect(viewport.scrollTop).toBe(392)
    expect(ticks[1].getAttribute('aria-current')).toBe('location')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
