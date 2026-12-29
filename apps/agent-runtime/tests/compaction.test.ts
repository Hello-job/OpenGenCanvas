import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentMessage, StreamFn } from '@earendil-works/pi-agent-core'
import { compactionCut, summaryMessage } from '../src/compaction.ts'

test('upstream compaction keeps a large tool result together with its assistant call', () => {
  const messages: AgentMessage[] = [
    { role: 'user', content: 'old context '.repeat(5000), timestamp: 1 },
    {
      role: 'assistant',
      content: [{ type: 'toolCall', id: 'read-1', name: 'canvas_get_state', arguments: {} }],
      api: 'openai-completions',
      provider: 'opengencanvas',
      model: 'fixture',
      stopReason: 'toolUse',
      timestamp: 2,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    },
    {
      role: 'toolResult',
      toolCallId: 'read-1',
      toolName: 'canvas_get_state',
      content: [{ type: 'text', text: 'node data '.repeat(5000) }],
      isError: false,
      timestamp: 3,
    },
  ]
  const cut = compactionCut({ messages, ids: [1, 2, 3], summary: '' }, 32000)
  assert.equal(cut, 1)
  assert.equal(messages[cut].role, 'assistant')
  assert.equal(messages[cut + 1].role, 'toolResult')
})
test('summary is contextual user data, never a system instruction or tool approval', () => {
  assert.deepEqual(summaryMessage(''), [])
  const [summary] = summaryMessage('node n1: retain photographic style')
  assert.equal(summary.role, 'user')
  assert.match(String(summary.content), /not new instructions or approval/)
})

test('Pi summary is persisted before replacing history and incomplete summaries are rejected', async () => {
  const { managedContext } = await import('../src/compaction.ts')
  const { createAssistantMessageEventStream } = await import('@earendil-works/pi-ai')
  const { buildModel } = await import('../src/runtime.ts')
  const model = buildModel({
    type: 'start',
    modelId: 'fixture',
    config: {
      compatibilityProfile: 'generic-chat-v1',
      maxTokensField: 'max_tokens',
      includeUsage: false,
      supportsImages: false,
      contextWindow: 64000,
      maxOutputTokens: 4096,
      capabilitySource: 'fixture',
      allowedReasoningEfforts: [],
      reasoningEffort: 'provider-default',
    },
    maxTokens: 4096,
    systemPrompt: '',
    tools: [],
    messages: [],
  })
  const messages: AgentMessage[] = [
    { role: 'user', content: 'earlier confirmed scope '.repeat(1800), timestamp: 1 },
    { role: 'user', content: 'another request '.repeat(1600), timestamp: 2 },
    { role: 'user', content: 'current request', timestamp: 3 },
  ]
  let saves = 0
  let calls = 0
  let truncated = false
  const stream: StreamFn = (_model, context) => {
    calls++
    assert.match(JSON.stringify(context), /earlier confirmed scope/)
    const result = createAssistantMessageEventStream()
    result.end({
      role: 'assistant',
      content: [{ type: 'text', text: 'Keep node scope; still awaiting approval.' }],
      api: 'openai-completions',
      provider: 'opengencanvas',
      model: 'fixture',
      stopReason: truncated ? 'length' : 'stop',
      timestamp: 4,
      usage: {
        input: 500,
        output: 10,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 510,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    })
    return result
  }
  const rpc = async (request: Record<string, unknown>) => {
    if (request.type === 'context') return { messages: [...messages], ids: [1, 2, 3], summary: '' }
    assert.equal(request.type, 'compact_save')
    saves++
    assert.equal((request.body as { firstKeptMessageId: number }).firstKeptMessageId, 2)
  }
  const result = await managedContext(rpc, model, stream, 2000)
  assert.equal(saves, 1)
  const last = result.at(-1)
  assert.ok(last?.role === 'user')
  assert.equal(last.content, 'current request')
  truncated = true
  await assert.rejects(managedContext(rpc, model, stream, 2000), /incomplete/)
  assert.equal(calls, 2, 'failed summary must not retry')
  assert.equal(saves, 1, 'partial summary must not become a checkpoint')
})
