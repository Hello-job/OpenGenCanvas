// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DirectorChatTurn } from '@/pages/canvas/director/components/conversation/chat-turn'
import { RunContent } from '@/pages/agent/components/run/run-content'
import { directorToolActivity } from '@/pages/canvas/director/utils/agent-presentation'
import type { DirectorConversationTurn } from '@/types/director'
import type { DirectorGenerationController } from '@/pages/canvas/director/hooks/use-director-generation'
import type { AgentRunDetail, AgentStep } from '@opengencanvas/client/types/agent'

function fixture(status = 'succeeded') {
  const turn = {
    run: {
      id: 'run',
      requestId: 'request',
      status,
      phase: 'finished',
      recoveryAction: 'none',
      turn: 1,
    },
    messages: [
      { id: 1, role: 'user', content: { text: '保留 <原场景>' } },
      { id: 2, role: 'assistant', content: { text: '**已调整**', stepId: 1 } },
    ],
    steps: [
      {
        id: 1,
        kind: 'model',
        previewText: '**已调整**',
        reasoningText: 'PRIVATE_REASONING',
        outcome: 'success',
      },
      {
        id: 2,
        kind: 'tool',
        name: 'director_apply',
        outcome: 'success',
        result: { details: { objectCount: 4, project: 'PRIVATE_SCENE' } },
      },
    ],
    resultReady: true,
    legacy: false,
  } as unknown as DirectorConversationTurn
  const controller = {
    node: { data: { director: {} } },
    busy: false,
    saveConfirmed: true,
    setDraft: vi.fn<DirectorGenerationController['setDraft']>(),
    inspect: vi.fn<DirectorGenerationController['inspect']>(),
    submit: vi.fn<DirectorGenerationController['submit']>(),
    refresh: vi.fn<DirectorGenerationController['refresh']>(),
    stop: vi.fn<DirectorGenerationController['stop']>(),
  } as unknown as DirectorGenerationController
  return { turn, controller }
}

it('uses the canvas message and tool surfaces without exposing scene payloads or reasoning', () => {
  const { turn, controller } = fixture()
  const director = document.createElement('div')
  director.innerHTML = renderToStaticMarkup(
    <DirectorChatTurn turn={turn} controller={controller} readOnly={false} />,
  )
  const canvas = document.createElement('div')
  canvas.innerHTML = renderToStaticMarkup(
    <RunContent
      detail={turn as AgentRunDetail}
      userId="user"
      disabled={false}
      onRevise={vi.fn<(id: string) => void>()}
      onReload={vi.fn<() => void>()}
      onContinue={vi.fn<() => void>()}
      onCompose={vi.fn<(text: string) => void>()}
    />,
  )
  for (const host of [canvas, director]) {
    expect(host.querySelector('[data-from="user"] .ogc-request-bubble')).not.toBeNull()
    expect(
      host.querySelector('[data-from="assistant"] [data-slot="agent-response"] strong')
        ?.textContent,
    ).toBe('已调整')
    expect(host.querySelector('[data-slot="tool-row"]')).not.toBeNull()
  }
  expect(director.textContent).toContain('4 个对象')
  expect(director.querySelectorAll('[data-from="assistant"]')).toHaveLength(1)
  expect(director.textContent).toContain('保留 <原场景>')
  expect(director.textContent).not.toMatch(/PRIVATE_REASONING|PRIVATE_SCENE/)
})

it('keeps public asset details and tool failures in the shared expandable rows', () => {
  const step = {
    id: 1,
    name: 'director_list_assets',
    outcome: 'success',
    result: { details: { props: ['chair', 'table'], characters: ['xbot'], private: 'SECRET' } },
  } as unknown as AgentStep
  expect(directorToolActivity(step, false)).toMatchObject({
    icon: 'read',
    chip: '3 项',
    detail: [{ text: '椅子 · 桌子 · Xbot' }],
    pending: false,
  })
  expect(JSON.stringify(directorToolActivity(step, false))).not.toContain('SECRET')
  step.outcome = 'pending'
  expect(directorToolActivity(step, true)).toMatchObject({ pending: true, failed: false })
  expect(directorToolActivity(step, false)).toMatchObject({
    pending: false,
    failed: true,
    chip: '未完成',
  })
  step.outcome = 'success'
  step.result!.isError = true
  expect(directorToolActivity(step, false).failed).toBe(true)
})

it('uses common loading and recovery feedback while preserving director permissions and callbacks', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  const { turn, controller } = fixture('running')
  turn.steps = []
  turn.messages = [turn.messages[0]]
  turn.run.phase = 'thinking'
  try {
    await act(async () =>
      root.render(<DirectorChatTurn turn={turn} controller={controller} readOnly />),
    )
    expect(host.querySelector('[data-slot="agent-loading"]')).not.toBeNull()
    expect(host.querySelector('button[aria-label^="停止"]')).toBeNull()
    turn.run.status = 'uncertain'
    await act(async () =>
      root.render(<DirectorChatTurn turn={turn} controller={controller} readOnly />),
    )
    expect(host.querySelector('[data-slot="agent-loading"]')).toBeNull()
    const check = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('核对状态'),
    )!
    await act(async () => check.click())
    expect(controller.refresh).toHaveBeenCalledOnce()
    expect(controller.submit).not.toHaveBeenCalled()
    turn.run.status = 'failed'
    await act(async () =>
      root.render(<DirectorChatTurn turn={turn} controller={controller} readOnly />),
    )
    const retry = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === '重试',
    )!
    expect(retry.disabled).toBe(true)
    await act(async () => retry.click())
    expect(controller.submit).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
  }
})
