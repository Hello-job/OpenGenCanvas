import { describe, expect, it } from 'vitest'
import { agentFeed } from '@/pages/agent/utils/feed'
import type {
  AgentStep,
  AgentRunDetail,
  AgentMediaRequest,
  AgentCanvasOperation,
  AgentInteraction,
} from '@opengencanvas/client/types/agent'

const step = (id: number, name = 'ogc_read_canvas', outcome: AgentStep['outcome'] = 'success') =>
  ({
    id,
    kind: 'tool',
    name,
    outcome,
    result: outcome === 'error' ? { isError: true } : null,
  }) as AgentStep
const detail = (steps: AgentStep[], interactions: AgentInteraction[] = []) =>
  ({
    run: { id: 'run', status: 'running' },
    steps,
    messages: [],
    interactions,
  }) as unknown as AgentRunDetail

describe('Run activity timeline', () => {
  it.each(['ogc_create_media', 'ogc_create_media_batch'])(
    'keeps %s size corrections internal and shows submitted failures',
    (name) => {
      const invalid = { ...step(2, name, 'error'), errorCode: 'invalid_tool_arguments' }
      const d = detail([invalid])
      expect(agentFeed(d, [], [])).toHaveLength(1)
      const issue = { path: '/parameters', rule: 'image_size', message: 'Missing size' }
      invalid.result = { isError: true, details: { issues: [issue] } }
      expect(agentFeed(d, [], [])).toHaveLength(0)
      const failed = {
        stepId: 2,
        status: 'approved',
        generation: { status: 'failed' },
      } as AgentMediaRequest
      expect(agentFeed(d, [failed], [])[0]).toMatchObject({ item: { media: failed } })
    },
  )
  it.each(['ogc_propose_edits', 'ogc_arrange_canvas'])(
    'omits stale %s proposals before and after rereading without hiding save conflicts',
    (name) => {
      const stale = { ...step(2, name, 'error'), errorCode: 'canvas_revision_changed' }
      const d = detail([step(1, 'read_skill_file'), stale])
      const visible = () =>
        agentFeed(d, [], []).flatMap((segment) =>
          segment.kind === 'operations' ? segment.items.map((item) => item.step.id) : [],
        )
      expect(visible()).toEqual([1])
      d.steps.push(step(3))
      expect(visible()).toEqual([1, 3])
      d.run.status = 'succeeded'
      expect(visible()).toEqual([1, 3])
      const conflict = { stepId: 2, status: 'conflict' } as AgentCanvasOperation
      expect(agentFeed(d, [], [conflict])[1]).toMatchObject({
        kind: 'message',
        item: { operation: conflict },
      })
      d.steps[1] = { ...stale, errorCode: 'canvas_read_only' }
      expect(visible()).toEqual([1, 2, 3])
    },
  )
  it('folds adjacent skill files across empty model checkpoints with a stable key', () => {
    const first = step(1, 'read_skill_file')
    const pending = step(3, 'read_skill_file', 'pending')
    const result = agentFeed(detail([first, { ...step(2), kind: 'model' }, pending]), [], [])
    const items = result.flatMap((segment) => (segment.kind === 'operations' ? segment.items : []))
    expect(items).toHaveLength(1)
    expect(items[0].id).toBe('run:1')
    expect(items[0].skillReadSteps?.map((s) => s.id)).toEqual([1, 3])
    expect(items[0].step.outcome).toBe('pending')
    expect(first.id).toBe(1)
  })
  it.each([{ previewText: '已读取资料' }, { reasoningText: '读取附属资料' }])(
    'keeps skill reads on their own side of model content: %j',
    (content) => {
      const result = agentFeed(
        detail([
          step(1, 'read_skill_file'),
          { ...step(2), kind: 'model', ...content },
          step(3, 'read_skill_file', 'pending'),
        ]),
        [],
        [],
      )
      expect(result.map((segment) => segment.kind)).toEqual([
        'operations',
        'previewText' in content ? 'message' : 'reasoning',
        'operations',
      ])
      const items = result.flatMap((segment) =>
        segment.kind === 'operations' ? segment.items : [],
      )
      expect(items.map((item) => item.skillReadSteps?.map((s) => s.id))).toEqual([[1], [3]])
      expect(items.map((item) => item.step.outcome)).toEqual(['success', 'pending'])
    },
  )
  it('does not fold failed skill reads or intervening actions into a successful read', () => {
    const result = agentFeed(
      detail([
        step(1, 'read_skill_file'),
        step(2, 'read_skill_file', 'error'),
        step(3, 'read_skill_file'),
        step(4, 'ogc_read_canvas'),
        step(5, 'read_skill_file'),
      ]),
      [],
      [],
    )
    const items = result.flatMap((segment) => (segment.kind === 'operations' ? segment.items : []))
    expect(items.map((item) => item.step.id)).toEqual([1, 2, 3, 4, 5])
    expect(items[1].step.result?.isError).toBe(true)
    expect(items[1].skillReadSteps).toBeUndefined()
  })
  it('merges consecutive operations across empty model steps and preserves the first key', () => {
    const first = detail([step(1), { ...step(2), kind: 'model' }])
    const before = agentFeed(first, [], [])
    const after = agentFeed(
      { ...first, steps: [...first.steps, step(3, 'read_skill_file')] },
      [],
      [],
    )
    expect(before).toHaveLength(1)
    expect(after).toHaveLength(1)
    expect(after[0].key).toBe(before[0].key)
    expect(after[0].kind === 'operations' && after[0].items).toHaveLength(2)
  })
  it('keeps public streamed text between operation groups', () => {
    const result = agentFeed(
      detail([step(1), { ...step(2), kind: 'model', previewText: '已读取参考' }, step(3)]),
      [],
      [],
    )
    expect(result.map((item) => item.kind)).toEqual(['operations', 'message', 'operations'])
    expect(result[1].kind === 'message' && result[1].item.text).toBe('已读取参考')
  })
  it('keeps checkpointed progress separate from reasoning and tools without duplicating its preview', () => {
    const d = detail([
      step(1),
      { ...step(2), kind: 'model', previewText: '已找到', reasoningText: '内部推理' },
      step(3),
    ])
    d.messages = [
      {
        id: 1,
        runId: 'run',
        createdAt: '2026-10-30T00:00:00Z',
        role: 'assistant',
        content: {
          stepId: 2,
          content: [
            { type: 'text', text: '已找到商品说明，将据此准备四张不同场景的图片。' },
            { type: 'toolCall', id: 'read', name: 'canvas_read_text', arguments: {} },
          ],
        },
      },
    ]
    const result = agentFeed(d, [], [])
    expect(result.map((item) => item.kind)).toEqual([
      'operations',
      'reasoning',
      'message',
      'operations',
    ])
    expect(result[1].kind === 'reasoning' && result[1].items[0].text).toBe('内部推理')
    expect(result[2].kind === 'message' && result[2].item.reasoning).toBeUndefined()
    expect(result[2].kind === 'message' && result[2].item.text).toBe(
      '已找到商品说明，将据此准备四张不同场景的图片。',
    )
    const reloaded = agentFeed(
      { ...d, steps: d.steps.map((s) => ({ ...s, previewText: '' })) },
      [],
      [],
    )
    expect(reloaded.map((segment) => segment.key)).toEqual(result.map((segment) => segment.key))
    expect(reloaded[2].kind === 'message' && reloaded[2].item.text).toBe(
      '已找到商品说明，将据此准备四张不同场景的图片。',
    )
  })
  it('hides successful plan carriers while retaining failed plan operations', () => {
    const result = agentFeed(
      detail([
        step(1, 'get_todo_list'),
        step(2, 'update_todo_list'),
        step(3, 'update_todo_list', 'error'),
      ]),
      [],
      [],
    )
    expect(result).toHaveLength(1)
    expect(result[0].kind === 'operations' && result[0].items.map((item) => item.step.id)).toEqual([
      3,
    ])
  })
  it('pins only the active question and retains answered history', () => {
    const pending = { id: 'question', stepId: 2, status: 'pending' } as AgentInteraction
    const d = detail([step(1), step(2, 'request_user_input')], [pending])
    expect(agentFeed(d, [], [], pending.id)).toHaveLength(1)
    const answered = agentFeed({ ...d, interactions: [{ ...pending, status: 'answered' }] }, [], [])
    expect(answered).toHaveLength(2)
    expect(answered[1].kind === 'message' && answered[1].item.question?.status).toBe('answered')
  })
  it('keeps one media preview through approval, generation and canvas save', () => {
    const media = {
      id: 'media',
      stepId: 2,
      status: 'pending',
      permissionMode: 'manual',
      canvasId: 'canvas',
    } as AgentMediaRequest
    const d = detail([step(1), step(2, 'ogc_create_media')])
    expect(agentFeed(d, [media], []).map((item) => item.kind)).toEqual(['operations', 'message'])
    const completed = {
      ...media,
      status: 'approved',
      generation: { status: 'succeeded' },
    } as AgentMediaRequest
    expect(agentFeed(d, [completed], []).at(-1)?.kind).toBe('message')
    const processing = agentFeed(
      d,
      [{ ...completed, generation: { ...completed.generation!, status: 'processing' } }],
      [],
    )
    const saved = agentFeed(d, [{ ...completed, canvasResultState: 'saved' }], [])
    expect(saved).toHaveLength(2)
    expect(saved[1].key).toBe(processing[1].key)
    expect(saved[1].kind === 'message' && saved[1].item.media?.id).toBe('media')
  })
  it('does not hide failed generation, conflicts or a standalone result in the operation feed', () => {
    const d = detail([step(1, 'ogc_create_media')])
    for (const status of ['failed', 'uncertain', 'succeeded'] as const) {
      const request = { stepId: 1, status: 'approved', generation: { status } } as AgentMediaRequest
      expect(agentFeed(d, [request], [])[0].kind).toBe('message')
    }
    const operation = {
      stepId: 1,
      status: 'conflict',
      permissionMode: 'automatic',
    } as AgentCanvasOperation
    expect(agentFeed(d, [], [operation])[0].kind).toBe('message')
  })
  it('never folds manual canvas approval into operations', () => {
    const op = {
      id: 'op',
      stepId: 1,
      kind: 'edit',
      status: 'pending',
      permissionMode: 'manual',
    } as AgentCanvasOperation
    expect(agentFeed(detail([step(1, 'ogc_propose_edits')]), [], [op])[0].kind).toBe('message')
    expect(
      agentFeed(detail([step(1, 'ogc_propose_edits')]), [], [{ ...op, status: 'applied' }])[0].kind,
    ).toBe('operations')
  })
})
