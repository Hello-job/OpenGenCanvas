import { expect, it } from 'vitest'
import { agentFeed } from '@/pages/agent/utils/feed'
import { canvasReadSummary } from '@/pages/agent/utils/canvas-read-summary'
import type { AgentRunDetail, AgentStep } from '@opengencanvas/client/types/agent'

function page(id: number, offset: number, count: number, total = 61, revision = 1): AgentStep {
  return {
    id,
    callId: `call-${id}`,
    kind: 'tool',
    name: 'canvas_get_state',
    outcome: 'success',
    result: {
      details: {
        readMode: 'directory',
        offset,
        canvasId: 'canvas',
        revision,
        totalNodes: total,
        nextOffset: offset + count,
        hasMore: offset + count < total,
        nodes: Array.from({ length: count }, (_, i) => ({
          id: `node-${offset + i}`,
          type: 'image',
        })),
      },
    },
  } as unknown as AgentStep
}
function feed(steps: AgentStep[], messages: AgentRunDetail['messages'] = []) {
  return agentFeed(
    {
      run: { id: 'run', status: 'running' },
      steps,
      messages,
      interactions: [],
    } as unknown as AgentRunDetail,
    [],
    [],
  )
}
const reads = (result: ReturnType<typeof feed>) =>
  result.flatMap((s) => (s.kind === 'operations' ? s.items : []))

it('keeps one stable row and unique cumulative counts across empty model checkpoints', () => {
  const steps = [
    page(1, 0, 20),
    { id: 2, kind: 'model' } as AgentStep,
    page(3, 20, 20),
    page(4, 40, 20),
    page(5, 60, 1),
  ]
  for (const [end, count] of [
    [1, 20],
    [3, 40],
    [4, 60],
    [5, 61],
  ]) {
    const result = feed(steps.slice(0, end))
    const items = reads(result)
    expect(items).toHaveLength(1)
    expect(items[0].id).toBe('run:1')
    expect(canvasReadSummary(items[0].step, items[0].canvasReadSteps)?.count).toBe(count)
  }
  const item = reads(feed(steps))[0]
  expect(canvasReadSummary(item.step, item.canvasReadSteps)).toMatchObject({
    count: 61,
    total: 61,
    partial: false,
  })
})

it('does not move later canvas pages ahead of intervening progress text', () => {
  const result = feed([
    page(1, 0, 20),
    { id: 2, kind: 'model', previewText: '继续读取' } as AgentStep,
    page(3, 20, 20),
    page(4, 40, 20),
  ])
  expect(result.map((segment) => segment.kind)).toEqual(['operations', 'message', 'operations'])
  const items = reads(result)
  expect(items.map((item) => item.canvasReadSteps?.map((step) => step.id))).toEqual([[1], [3, 4]])
  expect(items.map((item) => canvasReadSummary(item.step, item.canvasReadSteps)?.count)).toEqual([
    20, 40,
  ])
})

it('uses checkpoint arguments for historical pages and an in-flight continuation', () => {
  const first = page(1, 0, 20)
  const second = page(2, 20, 20)
  for (const step of [first, second]) {
    const details = step.result!.details as Record<string, unknown>
    delete details.readMode
    delete details.offset
  }
  const messages = [
    {
      id: 1,
      runId: 'run',
      createdAt: '2026-10-30T00:00:00Z',
      role: 'assistant',
      content: {
        content: [
          { type: 'toolCall', id: 'call-1', name: 'canvas_get_state', arguments: {} },
          { type: 'toolCall', id: 'call-2', name: 'canvas_get_state', arguments: { offset: 20 } },
        ],
      },
    },
  ] as AgentRunDetail['messages']
  const pending = { ...second, outcome: 'pending', result: null } as AgentStep
  expect(reads(feed([first, pending], messages))[0].canvasReadSteps).toHaveLength(2)
  const item = reads(feed([first, second], messages))[0]
  expect(canvasReadSummary(item.step, item.canvasReadSteps)?.count).toBe(40)
})

it('does not combine different snapshots, targeted reads, gaps, restarts or failed reads', () => {
  const targeted = page(2, 20, 1)
  targeted.result!.details = { ...(targeted.result!.details as object), readMode: 'nodes' }
  for (const next of [
    page(2, 20, 20, 61, 2),
    targeted,
    page(2, 40, 20),
    page(2, 0, 20),
    { ...page(2, 20, 20), outcome: 'error', result: { isError: true } } as AgentStep,
  ])
    expect(reads(feed([page(1, 0, 20), next]))).toHaveLength(2)
  expect(
    reads(
      feed([
        page(1, 0, 20),
        { id: 2, kind: 'tool', name: 'canvas_apply_ops' } as AgentStep,
        page(3, 20, 20),
      ]),
    ),
  ).toHaveLength(3)
})

it('does not inflate totals when a page contains duplicate node IDs', () => {
  const first = page(1, 0, 20)
  const next = page(2, 20, 20)
  next.result!.details = {
    ...(next.result!.details as object),
    nodes: (first.result!.details as Record<string, unknown>).nodes,
  }
  const item = reads(feed([first, next]))[0]
  expect(canvasReadSummary(item.step, item.canvasReadSteps)?.count).toBe(20)
})
