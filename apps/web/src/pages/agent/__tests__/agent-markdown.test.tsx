// @vitest-environment jsdom
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { AgentMarkdown } from '@/pages/agent/components/conversation/agent-markdown'
import { AgentMessageBody } from '@/pages/agent/components/conversation/agent-message-body'

function render(text: string) {
  const doc = document.createElement('div')
  doc.innerHTML = renderToStaticMarkup(createElement(AgentMarkdown, null, text))
  return doc
}

describe('agent Markdown integration', () => {
  it('renders saved assistant Markdown and GFM on the server', () => {
    const doc = render(
      '# 方案\n\n**保留构图**\n\n- 替换主体\n- 保留光线\n\n| 比例 | 清晰度 |\n| --- | --- |\n| 16:9 | 2K |\n\n```txt\n原始内容\n```',
    )
    expect(doc.querySelector('h2')?.textContent).toBe('方案')
    expect(doc.querySelector('strong')?.textContent).toBe('保留构图')
    expect(doc.querySelectorAll('li')).toHaveLength(2)
    expect(doc.querySelectorAll('th')).toHaveLength(2)
    expect(doc.querySelector('pre')?.textContent).toContain('原始内容')
  })

  it('does not execute model-provided HTML or javascript links', () => {
    const doc = render(
      '<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n[危险链接](javascript:alert%281%29)\n\n[文档](https://example.com/docs)',
    )
    expect(doc.querySelector('script, [onerror], [onclick]')).toBeNull()
    expect(doc.querySelector('a[href^="javascript:"]')).toBeNull()
    expect(doc.querySelector('a[href="https://example.com/docs"]')).not.toBeNull()
  })

  it('links only authorized nodes, preserving code, external URLs and unknown references', () => {
    const id = 'aaaaaaaa-0000-4000-8000-000000000002'
    const nodes = [
      {
        id,
        type: 'image',
        name: '商品场景图',
        data: { result: { contentType: 'image/png', url: '/api/v1/image-assets/asset' } },
      },
    ] as CanvasNode[]
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      <AgentMarkdown
        nodes={nodes}
        onFocusNode={vi.fn<(id: string) => void>()}
      >{`目标 @[node: ${id}] 和 \`${id}\`。\n\n[文档](https://example.com/${id})\n\n\`\`\`txt\n${id}\n\`\`\`\n\n@[node: missing] [未知](#agent-node:missing) [损坏](#agent-node:%ZZ)`}</AgentMarkdown>,
    )
    expect(doc.querySelectorAll('[data-agent-node-id]')).toHaveLength(2)
    expect(doc.querySelector('[data-agent-node-id]')?.textContent).toContain('图片节点商品场景图')
    expect(doc.querySelector('[data-agent-node-id] img')?.getAttribute('src')).toBe(
      '/api/v1/image-assets/asset',
    )
    expect(doc.querySelector(`a[href="https://example.com/${id}"]`)).not.toBeNull()
    expect(doc.querySelector('pre')?.textContent).toContain(id)
    expect(doc.textContent).toContain('@[node: missing]')
    expect(doc.querySelectorAll('a[href^="#agent-node:"]')).toHaveLength(2)
  })

  it('keeps user text literal and image references intact', () => {
    const text = '**原文** [image 1]'
    const parts = [
      { type: 'text', text: '**原文** ' },
      { type: 'image', assetId: 'aaaaaaaa-0000-4000-8000-000000000001' },
    ]
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      createElement(AgentMessageBody, { text, content: { parts } }),
    )
    expect(doc.querySelector('strong')).toBeNull()
    expect(doc.textContent).toContain('**原文**')
    expect(doc.querySelector('a')?.getAttribute('href')).toBe(
      '/api/v1/image-assets/aaaaaaaa-0000-4000-8000-000000000001',
    )
  })
})
