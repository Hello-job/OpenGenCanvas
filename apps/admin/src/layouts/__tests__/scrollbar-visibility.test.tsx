// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useScrollbarVisibility } from '../use-scrollbar-visibility'

function Shell() {
  useScrollbarVisibility()
  return (
    <main className="overflow-auto">
      <div className="overflow-x-auto" />
    </main>
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('只显示实际溢出的最近区域，弹出层滚动结束后恢复鼠标所在区域', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const host = document.createElement('div')
  const menu = document.createElement('div')
  menu.className = 'overflow-y-auto'
  document.body.append(host, menu)
  const root = createRoot(host)
  const visible = () => Array.from(document.querySelectorAll('[data-admin-scrollbar]'))
  try {
    await act(async () => root.render(<Shell />))
    const page = host.querySelector('main')!
    const table = page.firstElementChild!
    Object.defineProperty(page, 'scrollHeight', { value: 500 })
    table.dispatchEvent(new Event('pointerover'))
    expect(visible()).toEqual([page])

    Object.defineProperty(table, 'scrollWidth', { value: 600 })
    table.dispatchEvent(new Event('pointerover'))
    expect(visible()).toEqual([table])

    menu.dispatchEvent(new Event('scroll'))
    expect(visible()).toEqual([menu])
    vi.runAllTimers()
    expect(visible()).toEqual([table])
    table.dispatchEvent(new MouseEvent('pointerout'))
    expect(visible()).toEqual([])
  } finally {
    await act(async () => root.unmount())
    host.remove()
    menu.remove()
  }
})
