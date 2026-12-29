// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { MediaGenerationPreview } from '@/pages/agent/components/media/media-generation-preview'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

it('replaces four canvas loaders with real thumbnails and preserves the disclosure choice across completion', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const host = document.createElement('div')
  const root = createRoot(host)
  const requests = Array.from({ length: 4 }, (_, i) => ({
    id: `media-${i}`,
    kind: 'image',
    prompt: `商品 ${i}`,
    status: 'approved',
    generation: { status: 'processing' },
  })) as AgentMediaRequest[]
  const completed = requests.map((r, i) => ({
    ...r,
    canvasResultState: 'saved',
    generation: {
      ...r.generation,
      status: 'succeeded',
      result: { id: `asset-${i}`, url: `/media/${i}.png` },
    },
  })) as AgentMediaRequest[]
  try {
    await act(async () => root.render(<MediaGenerationPreview requests={requests} stale={false} />))
    expect(host.querySelectorAll('canvas')).toHaveLength(4)
    expect(host.textContent).toBe('图片生成')
    const toggle = host.querySelector('button')!
    await act(async () => toggle.click())
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelectorAll('canvas')).toHaveLength(0)
    await act(async () =>
      root.render(<MediaGenerationPreview requests={completed} stale={false} />),
    )
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await act(async () => toggle.click())
    expect(host.querySelectorAll('img')).toHaveLength(4)
    expect(host.querySelectorAll('canvas')).toHaveLength(0)
    expect(host.querySelectorAll('[aria-label="查看图片"]')).toHaveLength(4)
    expect(host.textContent).not.toContain('已保存')
    const thumb = host.querySelector('img')!
    await act(async () => thumb.dispatchEvent(new Event('error')))
    expect(host.querySelector('[aria-label="缩略图加载失败，打开图片"]')).not.toBeNull()
    expect(host.querySelectorAll('[aria-label="下载图片"]')).toHaveLength(4)
  } finally {
    await act(async () => root.unmount())
    canvas.mockRestore()
  }
})
