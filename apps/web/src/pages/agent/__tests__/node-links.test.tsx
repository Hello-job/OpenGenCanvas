// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { AgentMarkdown } from '../components/conversation/agent-markdown'

const id = '140af034-f0ec-4a1e-9f1f-3d11d9eeb658'
const nodes = [{ id, type: 'image', name: '图片节点', data: {} }] as CanvasNode[]

it('turns a complete mention into one authorized action and drops access when the node disappears', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  const focus = vi.fn<(value: string) => void>()
  const body = '已保存：@[node: ' + id + ']'
  try {
    await act(async () =>
      root.render(
        <AgentMarkdown nodes={nodes} onFocusNode={focus}>
          {body}
        </AgentMarkdown>,
      ),
    )
    expect(host.textContent).not.toContain('@[node:')
    const links = host.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0].dataset.ogcNodeId).toBe(id)
    links[0].click()
    expect(focus).toHaveBeenCalledWith(id)
    await act(async () =>
      root.render(
        <AgentMarkdown nodes={[]} onFocusNode={focus}>
          {body}
        </AgentMarkdown>,
      ),
    )
    expect(host.querySelector('a')).toBeNull()
    expect(host.textContent).toContain(body)
  } finally {
    await act(async () => root.unmount())
  }
})

it('leaves external links, fenced code, and unknown IDs alone', () => {
  const body = `[原链接](https://example.test/${id})\n\n~~~txt\n@[node: ${id}]\n~~~\n\n@[node: 00000000-0000-4000-8000-000000000000]`
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <AgentMarkdown nodes={nodes} onFocusNode={vi.fn<(value: string) => void>()}>
      {body}
    </AgentMarkdown>,
  )
  expect(host.querySelector('[data-ogc-node-id]')).toBeNull()
  expect(host.querySelector('a')?.getAttribute('href')).toBe('https://example.test/' + id)
  expect(host.querySelector('pre')?.textContent).toContain('@[node: ' + id + ']')
  expect(host.textContent).toContain('@[node: 00000000-0000-4000-8000-000000000000]')
})

it.each(['agent', 'ogc'])(
  'renders saved %s node links with the current fragment and checks access on every render',
  (namespace) => {
    const host = document.createElement('div')
    const body = `[历史节点](#${namespace}-node:${id}) [失效节点](#${namespace}-node:missing) [损坏](#${namespace}-node:%ZZ)`
    const render = (available: CanvasNode[]) => {
      host.innerHTML = renderToStaticMarkup(
        <AgentMarkdown nodes={available} onFocusNode={vi.fn<(id: string) => void>()}>
          {body}
        </AgentMarkdown>,
      )
    }
    render(nodes)
    expect(host.querySelectorAll('a')).toHaveLength(1)
    expect(host.querySelector('a')?.getAttribute('href')).toBe('#ogc-node:' + id)
    expect(host.textContent).toContain('失效节点')
    render([])
    expect(host.querySelector('a')).toBeNull()
  },
)
