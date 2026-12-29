// @vitest-environment jsdom
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { RunContent } from '@/pages/agent/components/run/run-content'
import { RunExecution } from '@/pages/agent/components/run/run-execution'
import { MediaRequestCard } from '@/pages/agent/components/media/media-request-card'
import { MediaGenerationPreview } from '@/pages/agent/components/media/media-generation-preview'
import { CanvasOperationCard } from '@/pages/agent/components/run/canvas-operation-card'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import type {
  AgentCanvasOperation,
  AgentMediaRequest,
  AgentRunDetail,
} from '@opengencanvas/client/types/agent'

const request = {
  id: 'media',
  sessionId: 'session',
  kind: 'image',
  modelName: '测试模型',
  permissionMode: 'automatic',
  status: 'pending',
  parameters: { ratio: '16:9' },
  prompt: '商品图',
} as unknown as AgentMediaRequest
const bridge = {
  approve: vi.fn<() => Promise<void>>(),
  decideOperation: vi.fn<() => Promise<void>>(),
}
function renderMedia(value: AgentMediaRequest, mediaIssues = {}) {
  const client = new QueryClient()
  const element = createElement(MediaRequestCard, { request: value, userId: 'user', stale: false })
  const doc = document.createElement('div')
  doc.innerHTML = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        CanvasAgentBridgeContext.Provider,
        { value: { ...bridge, mediaIssues } },
        element,
      ),
    ),
  )
  client.clear()
  return doc
}

describe('runtime presentation and permission boundaries', () => {
  it('keeps legacy unknown media results check-only even after the Agent was stopped', () => {
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      createElement(RunExecution, {
        detail: {
          run: { status: 'cancelled', recoveryAction: 'new_run' },
          steps: [],
        } as unknown as AgentRunDetail,
        disabled: false,
        uncertainResult: true,
        onReload: vi.fn<() => void>(),
        onContinue: vi.fn<() => void>(),
      }),
    )
    expect(doc.textContent).toContain('重新发送可能重复执行并产生费用')
    expect([...doc.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      '重新读取状态',
    ])
  })
  it('renders no execution diagnostics or footer for a successful run', () => {
    const html = renderToStaticMarkup(
      createElement(RunExecution, {
        detail: {
          run: {
            id: 'internal-run-id',
            status: 'succeeded',
            recoveryAction: 'none',
            workerAttempt: 1,
            workerMaxAttempts: 3,
            eventCursor: 11,
          },
          steps: [{ id: 1 }],
        } as unknown as AgentRunDetail,
        disabled: false,
        onReload: vi.fn<() => void>(),
        onContinue: vi.fn<() => void>(),
      }),
    )
    expect(html).toBe('')
  })
  it('uses the imported working indicator while the model is pending', () => {
    const detail = {
      run: { id: 'run', turn: 1, status: 'running', phase: 'model', recoveryAction: 'none' },
      messages: [],
      steps: [{ id: 1, kind: 'model', outcome: 'pending' }],
    } as unknown as AgentRunDetail
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      createElement(RunContent, {
        detail,
        userId: 'user',
        disabled: false,
        onRevise: vi.fn<(id: string) => void>(),
        onCompose: vi.fn<(text: string) => void>(),
        onReload: vi.fn<() => void>(),
        onContinue: vi.fn<() => void>(),
      }),
    )
    expect(doc.querySelectorAll('[data-slot=agent-loading]')).toHaveLength(1)
    expect(doc.querySelectorAll('[role="status"]')).toHaveLength(1)
    expect(doc.querySelector('[data-slot=agent-loading]')?.textContent).toContain('思考中')
    expect(doc.textContent).not.toMatch(/执行记录 · \d+ 步/)
  })
  it.each([
    ['running', 'pending', '正在整理上下文'],
    ['succeeded', 'success', '已整理上下文'],
    ['failed', 'uncertain', '上下文整理未完成'],
    ['cancelled', 'uncertain', '已停止整理上下文'],
  ])('keeps the %s compaction step under the corresponding turn', (status, outcome, text) => {
    const detail = {
      run: { id: 'run', turn: 2, status, phase: 'model', recoveryAction: 'none' },
      messages: [{ id: 1, role: 'user', content: { text: '这一轮的请求' } }],
      steps: [{ id: 1, name: 'context_compaction', kind: 'model', outcome }],
    } as unknown as AgentRunDetail
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      createElement(RunContent, {
        detail,
        userId: 'user',
        disabled: false,
        onRevise: vi.fn<(id: string) => void>(),
        onCompose: vi.fn<(message: string) => void>(),
        onReload: vi.fn<() => void>(),
        onContinue: vi.fn<() => void>(),
      }),
    )
    const turn = doc.querySelector('[data-slot="message-turn"]')
    const issue = status === 'failed' ? '失败' : ''
    expect(turn?.textContent).toContain(`这一轮的请求${issue}${text}`)
    expect(turn?.querySelector('[data-slot="context-compaction"]')?.textContent).toBe(text)
    expect(turn?.querySelector('[data-slot="agent-loading"]')).toBeNull()
  })
  it('does not ask for approval while preparing an automatic request', () => {
    const doc = renderMedia(request)
    expect(doc.querySelector('[data-slot="image-generation"]')).not.toBeNull()
    expect(doc.querySelectorAll('button')).toHaveLength(1)
    expect(doc.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('准备生成')
    expect(doc.textContent).not.toContain('批准')
  })
  it('keeps manual approval for a frozen manual request', () => {
    const doc = renderMedia({ ...request, permissionMode: 'manual' })
    expect(doc.querySelector('[data-slot="image-generation"]')).toBeNull()
    expect(
      [...doc.querySelectorAll('button')].some((b) => b.textContent?.includes('确认生成')),
    ).toBe(true)
  })
  it.each(['image', 'video', 'audio'] as const)(
    'displays the actual %s error inside the generation card',
    (kind) => {
      const doc = renderMedia({
        ...request,
        kind,
        status: 'approved',
        generation: {
          status: 'uncertain',
          errorCode: 'upstream_unauthorized',
        } as NonNullable<AgentMediaRequest['generation']>,
      })
      const problem = doc.querySelector('[data-slot="media-task-problem"]')
      expect(problem?.querySelector('[role="alert"]')?.textContent).toContain(
        '结果待核对 · 生成渠道鉴权失败，请联系管理员',
      )
      expect(problem?.querySelector('button')?.textContent).toBe('重新读取状态')
      expect(doc.textContent).not.toContain('upstream_unauthorized')
    },
  )
  it('labels each failed image by its position in the batch', () => {
    const requests = ['upstream_unavailable', 'upstream_insufficient_balance'].map(
      (errorCode, index) => ({
        ...request,
        id: `media-${index}`,
        status: 'approved' as const,
        generation: { status: 'failed', errorCode } as NonNullable<AgentMediaRequest['generation']>,
      }),
    )
    const html = renderToStaticMarkup(
      createElement(MediaGenerationPreview, { requests, stale: false }),
    )
    const doc = document.createElement('div')
    doc.innerHTML = html
    expect([...doc.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent)).toEqual([
      '第 1 张图片 · 生成失败 · 生成服务未能正常响应',
      '第 2 张图片 · 生成失败 · 生成渠道余额不足，请联系管理员',
    ])
  })
  it('places the context limit card below the affected message with the new-conversation action last', () => {
    const detail = {
      run: {
        id: 'run',
        turn: 2,
        status: 'failed',
        errorCode: 'agent_context_limit',
        recoveryAction: 'new_run',
      },
      messages: [{ id: 1, role: 'user', content: { text: '整理这组素材' } }],
      steps: [{ id: 1, name: 'context_compaction', kind: 'model', outcome: 'success' }],
    } as unknown as AgentRunDetail
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      createElement(RunContent, {
        detail,
        userId: 'user',
        disabled: false,
        onRevise: vi.fn<(id: string) => void>(),
        onCompose: vi.fn<(message: string) => void>(),
        onReload: vi.fn<() => void>(),
        onContinue: vi.fn<() => void>(),
      }),
    )
    const card = doc.querySelector('[data-slot="context-limit-card"]')
    expect(doc.querySelector('[data-from="user"]')?.nextElementSibling).toBe(card)
    expect(card?.querySelector('[role="alert"]')?.textContent).toContain('对话内容已达上限')
    expect([...card!.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      '重新读取状态',
      '在新对话继续',
    ])
    expect(doc.querySelector('[data-slot="agent-run-status"]')).toBeNull()
  })
  it('keeps the media error and status refresh in its card without repeating a run footer', () => {
    const media = {
      ...request,
      stepId: 1,
      status: 'approved',
      generation: { status: 'uncertain', errorCode: 'upstream_unauthorized' },
    } as AgentMediaRequest
    const detail = {
      run: {
        id: 'run',
        turn: 1,
        status: 'uncertain',
        errorCode: 'media_generation_uncertain',
        recoveryAction: 'check_result',
      },
      messages: [],
      steps: [{ id: 1, kind: 'tool', name: 'ogc_create_media', outcome: 'uncertain' }],
    } as unknown as AgentRunDetail
    const client = new QueryClient()
    try {
      const doc = document.createElement('div')
      doc.innerHTML = renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client },
          createElement(RunContent, {
            detail,
            media: [media],
            userId: 'user',
            disabled: false,
            onRevise: vi.fn<(id: string) => void>(),
            onCompose: vi.fn<(text: string) => void>(),
            onReload: vi.fn<() => void>(),
            onContinue: vi.fn<() => void>(),
          }),
        ),
      )
      expect(doc.querySelector('[data-slot="agent-run-status"]')).toBeNull()
      expect(doc.querySelectorAll('[data-slot="media-task-problem"]')).toHaveLength(1)
      expect(doc.textContent).not.toContain('准备继续')
    } finally {
      client.clear()
    }
  })
  it.each(['image', 'video'] as const)('shows real generation and save states for %s', (kind) => {
    for (const [status, label] of [
      ['queued', '排队中'],
      ['submitting', '提交中'],
      ['processing', '生成中'],
      ['saving', '归档中'],
    ] as const) {
      const doc = renderMedia({
        ...request,
        kind,
        status: 'approved',
        generation: { status } as unknown as AgentMediaRequest['generation'],
      })
      expect(doc.textContent).not.toContain('%')
      const announced =
        kind === 'image'
          ? doc.querySelector('[role="img"]')?.getAttribute('aria-label')
          : doc.querySelector('[role="status"]')?.textContent
      expect(announced).toContain(label)
      expect(!!doc.querySelector('[data-slot="image-generation"]')).toBe(kind === 'image')
      expect(doc.textContent).toBe(kind === 'image' ? '图片生成' : `视频${label}`)
    }
  })
  it('offers deliberate recovery when an automatic submission is uncertain', () => {
    const doc = renderMedia(request, { media: '提交结果待核对' })
    expect(doc.querySelector('[data-slot="image-generation"]')).toBeNull()
    expect(doc.querySelector('[role="alert"]')?.textContent).toContain('提交结果待核对')
    expect(doc.textContent).toContain('核对并继续')
    expect(doc.textContent).not.toContain('批准本次')
  })
  it('shows the entire multiline storyboard before approval', () => {
    const text = '第一镜\n' + '中'.repeat(500) + '\n第三镜：金色字标定格。'
    const operation = {
      status: 'pending',
      permissionMode: 'manual',
      batch: {
        nodes: { create: [{ name: '分镜', data: { text } }], update: [], delete: [] },
        edges: { create: [] },
      },
    } as unknown as AgentCanvasOperation
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      createElement(CanvasOperationCard, { operation, stale: false }),
    )
    expect(doc.querySelector('li')?.textContent).toBe('新增 分镜：' + text)
  })
  it('does not show save or reject actions for automatic canvas work', () => {
    const operation = {
      status: 'pending',
      kind: 'edit',
      permissionMode: 'automatic',
      batch: { nodes: { create: [], update: [] }, edges: { create: [] } },
    } as unknown as AgentCanvasOperation
    const doc = document.createElement('div')
    doc.innerHTML = renderToStaticMarkup(
      createElement(CanvasOperationCard, { operation, stale: false }),
    )
    expect(doc.textContent).toContain('保存中')
    expect(
      [...doc.querySelectorAll('button')].map((button) => button.textContent).join(' '),
    ).not.toMatch(/确认执行|暂不执行/)
  })
})
