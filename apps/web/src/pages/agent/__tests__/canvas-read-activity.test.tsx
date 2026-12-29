// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { CanvasReadActivity } from '@/pages/agent/components/run/canvas-read-activity'
import type { RunTimelineEntry } from '@/pages/agent/utils/feed'

it('transitions from working to a single disclosure with snapshot counts and future-type fallback', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  const item = {
    id: 'read',
    step: { name: 'ogc_read_canvas', outcome: 'pending' },
  } as RunTimelineEntry
  try {
    await act(async () => root.render(<CanvasReadActivity item={item} live />))
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(host.textContent).toBe('读取画布读取中')
    expect(host.querySelector('[class~="motion-safe:animate-spin"]')).not.toBeNull()
    const completed = {
      ...item,
      step: {
        ...item.step,
        outcome: 'success',
        result: {
          details: {
            nodes: [
              { type: 'image' },
              { type: 'image' },
              { type: 'text' },
              { type: 'video' },
              { type: 'audio' },
              { type: 'future' },
            ],
            totalNodes: 60,
          },
        },
      },
    } as RunTimelineEntry
    await act(async () => root.render(<CanvasReadActivity item={completed} live={false} />))
    expect(host.querySelector('[class~="motion-safe:animate-spin"]')).toBeNull()
    expect(host.textContent).toContain('6 / 60 个节点')
    expect(host.querySelectorAll('button')).toHaveLength(1)
    const button = host.querySelector('button')!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    await act(async () => button.click())
    expect(host.textContent).not.toContain('本次读取')
    expect(host.querySelector('ul')?.getAttribute('aria-label')).toBe('本次读取的节点分类')
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '图片2',
      '文本1',
      '视频1',
      '音频1',
      '其他1',
    ])
    expect(host.querySelectorAll('li svg')).toHaveLength(5)
    await act(async () => button.click())
    expect(host.querySelector('ul')).toBeNull()
    expect(host.querySelectorAll('button')).toHaveLength(1)
  } finally {
    await act(async () => root.unmount())
  }
})
