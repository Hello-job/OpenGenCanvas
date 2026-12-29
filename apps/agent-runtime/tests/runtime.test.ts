import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { execute, type Start } from '../src/runtime.ts'

function sse(delta: Record<string, unknown>, finish: string): string {
  return (
    [
      { choices: [{ index: 0, delta, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: finish }] },
    ]
      .map((value) => `data: ${JSON.stringify(value)}\n\n`)
      .join('') + 'data: [DONE]\n\n'
  )
}
const start: Start = {
  type: 'start',
  modelId: 'configured-deepseek-id',
  maxTokens: 4096,
  config: {
    compatibilityProfile: 'deepseek-chat-v1',
    maxTokensField: 'max_tokens',
    includeUsage: true,
    supportsImages: false,
    contextWindow: 128000,
    maxOutputTokens: 8192,
    capabilitySource: 'fixture',
    allowedReasoningEfforts: [],
    reasoningEffort: 'provider-default',
  },
  systemPrompt: 'Test only',
  messages: [{ role: 'user', content: 'Save a draft', timestamp: 1 }],
  tools: [
    {
      name: 'save_creative_draft',
      label: 'Save',
      description: 'Save a draft',
      parameters: {
        type: 'object',
        properties: { title: { type: 'string' }, content: { type: 'string' } },
        required: ['title', 'content'],
        additionalProperties: false,
      },
    },
  ],
}

test('completion feedback requests a new bounded correction after the committed final checkpoint', async () => {
  const order: string[] = []
  let checks = 0
  let fetches = 0
  await execute({ ...start, codeAcceptance: true }, async (request) => {
    order.push(String(request.type))
    if (request.type === 'fetch') {
      fetches++
      if (fetches === 2) assert.match(JSON.stringify(request.body), /actual bytes: 26/)
      return { body: sse({ content: 'Completed' }, 'stop') }
    }
    if (request.type === 'completion_check') {
      checks++
      return checks === 1
        ? { complete: false, feedback: 'Harness: actual bytes: 26, expected: 25. Repair.' }
        : { complete: true }
    }
    return null
  })
  assert.deepEqual(order, [
    'fetch',
    'checkpoint',
    'completion_check',
    'fetch',
    'checkpoint',
    'completion_check',
  ])
})

test('Pi persists public progress before tools and replays it separately from DeepSeek reasoning', async () => {
  const order: string[] = []
  const requests: Record<string, unknown>[] = []
  let fetches = 0
  await execute(start, async (request) => {
    requests.push(request)
    order.push(request.type as string)
    if (request.type === 'fetch') {
      fetches++
      const body = request.body as {
        messages: { role: string; content?: string; reasoning_content?: string }[]
        thinking?: unknown
      }
      assert.equal(body.thinking, undefined, 'provider default must not be silently disabled')
      if (fetches === 1)
        return {
          body: sse(
            {
              reasoning_content: 'private reasoning',
              content: '我会先保存这份草稿。',
              tool_calls: [
                {
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: {
                    name: 'save_creative_draft',
                    arguments: JSON.stringify({ title: 'Title', content: 'Draft' }),
                  },
                },
              ],
            },
            'tool_calls',
          ),
        }
      assert.equal(
        body.messages.find((m) => m.role === 'assistant')?.reasoning_content,
        'private reasoning',
      )
      assert.equal(
        body.messages.find((m) => m.role === 'assistant')?.content,
        '我会先保存这份草稿。',
      )
      return { body: sse({ content: 'Saved.' }, 'stop') }
    }
    if (request.type === 'tool')
      return { content: [{ type: 'text', text: '{"saved":true}' }], details: { saved: true } }
    return null
  })
  assert.deepEqual(order, ['fetch', 'checkpoint', 'tool', 'fetch', 'checkpoint'])
  assert.equal(fetches, 2)
  const checkpoint = requests.find((request) => request.type === 'checkpoint')?.body as {
    content: { type: string; text?: string }[]
  }
  assert.equal(
    checkpoint.content.find((block) => block.type === 'text')?.text,
    '我会先保存这份草稿。',
  )
  assert.ok(checkpoint.content.some((block) => block.type === 'toolCall'))
  assert.ok(!JSON.stringify(requests).includes('server-owned'))
})

test('a failed checkpoint prevents tool execution and another provider call', async () => {
  let calls = 0
  await assert.rejects(
    execute(start, async (request) => {
      if (request.type === 'fetch') {
        calls++
        return {
          body: sse(
            {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: {
                    name: 'save_creative_draft',
                    arguments: '{"title":"T","content":"D"}',
                  },
                },
              ],
            },
            'tool_calls',
          ),
        }
      }
      if (request.type === 'checkpoint') throw new Error('database_unavailable')
      assert.fail('tool executed without durable checkpoint')
    }),
  )
  assert.equal(calls, 1)
})

test('an output-limited reply never continues or replays a truncated checkpoint', async () => {
  let fetches = 0
  await assert.rejects(
    execute(start, async (request) => {
      if (request.type === 'fetch') {
        fetches++
        return { body: sse({ content: 'Incomplete source' }, 'length') }
      }
      assert.equal(request.type, 'checkpoint')
      return null
    }),
    /agent_output_limit/,
  )
  assert.equal(fetches, 1)
  await assert.rejects(
    execute(
      {
        ...start,
        messages: [
          ...start.messages,
          {
            role: 'assistant',
            content: [],
            api: 'openai-completions',
            provider: 'opengencanvas',
            model: start.modelId,
            stopReason: 'length',
            usage: {
              input: 1,
              output: 1,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 2,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            timestamp: 1,
          },
        ],
      },
      async () => {
        assert.fail('replayed a truncated model checkpoint')
      },
    ),
    /agent_output_limit/,
  )
})

test('only a validated, adjacent creative call is offered for parallel dispatch', async () => {
  const name = 'delegate_short_drama'
  for (const valid of [true, false]) {
    const requests: Record<string, unknown>[] = []
    let first = true
    await execute({ ...start, tools: [{ ...start.tools[0], name }] }, async (request) => {
      if (request.type === 'fetch') {
        if (!first) return { body: sse({ content: 'Done' }, 'stop') }
        first = false
        const tool_calls = ['cast', 'board'].map((id, index) => ({
          index,
          id,
          type: 'function',
          function: {
            name,
            arguments: JSON.stringify(index && !valid ? {} : { title: id, content: id }),
          },
        }))
        return { body: sse({ tool_calls }, 'tool_calls') }
      }
      if (request.type === 'checkpoint') return null
      requests.push(request)
      return { content: [{ type: 'text', text: 'receipt' }], details: {} }
    })
    assert.deepEqual(
      requests.map((req) => [req.type, req.callId, req.parallelCallId]),
      [
        ['tool', 'cast', valid ? 'board' : undefined],
        [valid ? 'tool' : 'tool_rejected', 'board', undefined],
      ],
    )
  }
})

test('Pi schema rejection is durably recorded and sanitized before the next model request', async () => {
  const order: string[] = []
  let fetches = 0
  await execute(start, async (request) => {
    order.push(request.type as string)
    if (request.type === 'fetch') {
      if (++fetches === 1)
        return {
          body: sse(
            {
              tool_calls: [
                {
                  index: 0,
                  id: 'bad_1',
                  type: 'function',
                  function: { name: 'save_creative_draft', arguments: '{"title":42}' },
                },
              ],
            },
            'tool_calls',
          ),
        }
      assert.ok(JSON.stringify(request.body).includes('invalid_tool_arguments'))
      return { body: sse({ content: 'Please provide the draft.' }, 'stop') }
    }
    if (request.type === 'tool_rejected') {
      assert.equal(request.callId, 'bad_1')
      assert.deepEqual(request.arguments, { title: 42 })
      assert.ok(Array.isArray(request.issues))
      assert.ok(
        (request.issues as { path: string; rule: string }[]).some(
          (issue) => issue.rule === 'required',
        ),
      )
      assert.ok(!JSON.stringify(request.issues).includes('42'))
      return {
        content: [{ type: 'text', text: 'invalid_tool_arguments' }],
        details: { error: 'invalid_tool_arguments' },
        isError: true,
      }
    }
    if (request.type === 'tool') assert.fail('invalid tool executed')
    return null
  })
  assert.deepEqual(order, ['fetch', 'checkpoint', 'tool_rejected', 'fetch', 'checkpoint'])
})

test(
  'process RPC forwards a genuine SSE response and completes without another reply frame',
  { timeout: 10000 },
  async () => {
    const child = spawn(process.execPath, ['src/index.ts'], {
      cwd: import.meta.dirname + '/..',
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const lines = createInterface({ input: child.stdout })
    const frames: string[] = []
    child.stdin.write(JSON.stringify(start) + '\n')
    try {
      for await (const line of lines) {
        const message = JSON.parse(line)
        frames.push(message.type)
        if (message.type === 'fetch') {
          for (const chunk of sse({ content: 'Saved.' }, 'stop').split(/(?<=\n)/))
            child.stdin.write(JSON.stringify({ id: message.id, stream: 'chunk', chunk }) + '\n')
          child.stdin.write(JSON.stringify({ id: message.id, stream: 'end' }) + '\n')
        } else if (message.type === 'checkpoint')
          child.stdin.write(JSON.stringify({ id: message.id, result: null }) + '\n')
        else if (message.type === 'done' || message.type === 'failed') break
      }
      assert.deepEqual(frames, ['fetch', 'checkpoint', 'done'])
    } finally {
      child.kill()
      lines.close()
    }
  },
)

test('resume completes only missing checkpoint calls before making another model request', async () => {
  const calls: string[] = []
  await execute(
    {
      ...start,
      messages: [
        ...start.messages,
        {
          role: 'assistant',
          content: [
            { type: 'text', text: '接下来保存两份草稿。' },
            {
              type: 'toolCall',
              id: 'already_saved',
              name: 'save_creative_draft',
              arguments: { title: 'A', content: 'A' },
            },
            {
              type: 'toolCall',
              id: 'waiting',
              name: 'save_creative_draft',
              arguments: { title: 'B', content: 'B' },
            },
          ],
          api: 'openai-completions',
          provider: 'opengencanvas',
          model: start.modelId,
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
          stopReason: 'toolUse',
          timestamp: 2,
        },
        {
          role: 'toolResult',
          toolCallId: 'already_saved',
          toolName: 'save_creative_draft',
          content: [{ type: 'text', text: 'saved' }],
          isError: false,
          timestamp: 3,
        },
      ],
    },
    async (request) => {
      calls.push(request.type === 'tool' ? String(request.callId) : String(request.type))
      if (request.type === 'tool')
        return { content: [{ type: 'text', text: 'resumed' }], details: { saved: true } }
      if (request.type === 'fetch') {
        assert.ok(JSON.stringify(request.body).includes('resumed'))
        assert.equal(JSON.stringify(request.body).split('接下来保存两份草稿。').length - 1, 1)
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(sse({ content: 'Done.' }, 'stop')))
              controller.close()
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        )
      }
      return null
    },
  )
  assert.deepEqual(calls, ['waiting', 'fetch', 'checkpoint'])
})

test('managed context retains Pi system instructions and tool declarations', async () => {
  let fetched = false
  await execute(
    {
      ...start,
      contextManagement: true,
      systemPrompt: 'Frozen skill instructions: 电商套图; byteLength=25, noTrailingNewline=true',
    },
    async (request) => {
      if (request.type === 'context')
        return {
          messages: start.messages,
          ids: [1],
          summary: 'Historical node preference',
          feedback: 'Harness verification: actual bytes 26, expected 25',
        }
      if (request.type === 'fetch') {
        fetched = true
        const body = request.body as {
          messages: { role: string; content: string }[]
          tools: unknown[]
        }
        assert.ok(
          body.messages.some(
            (message) =>
              message.role === 'system' &&
              message.content.includes('Frozen skill instructions: 电商套图'),
          ),
        )
        assert.ok(body.tools.length > 0)
        assert.ok(JSON.stringify(body.messages).includes('Historical node preference'))
        assert.ok(JSON.stringify(body.messages).includes('byteLength=25'))
        assert.match(String(body.messages.at(-1)?.content), /actual bytes 26, expected 25/)
        return { body: sse({ content: 'Done' }, 'stop') }
      }
      assert.equal(request.type, 'checkpoint')
      return null
    },
  )
  assert.ok(fetched)
})

test('skill preview pixels remain markers until the Go vision boundary resolves them', async () => {
  const marker = Buffer.from(
    'opengencanvas-skill-output:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  ).toString('base64')
  let fetches = 0
  await execute(
    {
      ...start,
      config: { ...start.config, supportsImages: true },
    },
    async (request) => {
      if (request.type === 'tool')
        return {
          content: [
            { type: 'text', text: 'Preview of the saved skill output' },
            { type: 'image', mimeType: 'image/jpeg', data: marker },
          ],
          details: { viewed: true },
        }
      if (request.type === 'fetch') {
        fetches++
        if (fetches === 2) {
          const body = request.body as {
            messages: { role: string; content: unknown }[]
          }
          assert.ok(
            body.messages.some(
              (message) =>
                message.role === 'user' &&
                JSON.stringify(message.content).includes(`data:image/jpeg;base64,${marker}`),
            ),
          )
        }
        return new Response(
          sse(
            fetches === 1
              ? {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'preview',
                      type: 'function',
                      function: {
                        name: 'save_creative_draft',
                        arguments: JSON.stringify({ title: 'fixture', content: 'fixture' }),
                      },
                    },
                  ],
                }
              : { content: 'Preview inspected.' },
            fetches === 1 ? 'tool_calls' : 'stop',
          ),
          { headers: { 'content-type': 'text/event-stream' } },
        )
      }
      return null
    },
  )
  assert.equal(fetches, 2)
})
