import { describe, expect, it } from 'vitest'
import {
  acceptanceUnknown,
  pendingAgentKey,
  readPendingAgent,
} from '@/pages/agent/session/submission'
import { APIError } from '@opengencanvas/client/services/api/auth'

const input = {
  requestId: 'request-1',
  modelId: 'model-1',
  modelRevision: 'v1',
  text: '未确认的输入',
  skillId: 'storyboard',
  skillRevision: 'revision-1',
}

describe('Agent acceptance recovery', () => {
  it('isolates recovery by account and preserves the exact request body', () => {
    const values = new Map([[pendingAgentKey('alice'), JSON.stringify(input)]])
    const storage = { getItem: (key: string) => values.get(key) ?? null }
    expect(readPendingAgent(storage, 'alice')).toEqual(input)
    expect(readPendingAgent(storage, 'bob')).toBeNull()
  })
  it('does not silently discard malformed recovery records', () => {
    expect(() => readPendingAgent({ getItem: () => '{broken' }, 'alice')).toThrow(SyntaxError)
    expect(() => readPendingAgent({ getItem: () => '{}' }, 'alice')).toThrow('提交恢复记录无法读取')
  })
  it('recovers image/file identities and the frozen skill without persisting pixels or URLs', () => {
    const parts = [
      { type: 'image', assetId: 'aaaaaaaa-0000-4000-8000-000000000001' },
      { type: 'text', text: ' and ' },
      { type: 'file', fileId: 'bbbbbbbb-0000-4000-8000-000000000001' },
    ]
    const rich = { ...input, text: '[image 1] and [file 1]', parts }
    expect(readPendingAgent({ getItem: () => JSON.stringify(rich) }, 'alice')).toEqual(rich)
    expect(() =>
      readPendingAgent({ getItem: () => JSON.stringify({ ...rich, text: 'tampered' }) }, 'alice'),
    ).toThrow('引用无法读取')
  })
  it('retains uncertain transport failures but treats explicit rejections as definite', () => {
    expect(acceptanceUnknown(new TypeError('network'))).toBe(true)
    expect(acceptanceUnknown(new APIError(503, 'internal_error'))).toBe(true)
    expect(acceptanceUnknown(new APIError(409, 'agent_session_changed'))).toBe(false)
    expect(acceptanceUnknown(new APIError(400, 'invalid_agent_request'))).toBe(false)
  })
})

it('recovers the exact sorted image order and rejects mismatched projections', () => {
  const a = 'aaaaaaaa-0000-4000-8000-000000000001'
  const b = 'aaaaaaaa-0000-4000-8000-000000000002'
  const sorted = {
    ...input,
    parts: [
      { type: 'image', assetId: a },
      { type: 'image', assetId: b },
    ],
    imageOrder: [b, a],
    text: '[image 2][image 1]',
  }
  expect(readPendingAgent({ getItem: () => JSON.stringify(sorted) }, 'alice')).toEqual(sorted)
  for (const imageOrder of [[], [a, a], [a, b], [b]]) {
    expect(() =>
      readPendingAgent({ getItem: () => JSON.stringify({ ...sorted, imageOrder }) }, 'alice'),
    ).toThrow('引用无法读取')
  }
})

it('isolates canvas recovery and only adopts a legacy request in its owning canvas', () => {
  const a = { ...input, mediaOptions: { permissionMode: 'manual', context: { canvasId: 'a' } } }
  const b = {
    ...input,
    requestId: 'request-b',
    mediaOptions: { permissionMode: 'manual', context: { canvasId: 'b' } },
  }
  const values = new Map([
    [pendingAgentKey('alice'), JSON.stringify(a)],
    [pendingAgentKey('alice', 'b'), JSON.stringify(b)],
  ])
  const storage = { getItem: (key: string) => values.get(key) ?? null }
  expect(readPendingAgent(storage, 'alice', 'a')).toEqual(a)
  expect(readPendingAgent(storage, 'alice', 'b')).toEqual(b)
  expect(readPendingAgent(storage, 'alice', 'c')).toBeNull()
  expect(readPendingAgent(storage, 'alice')).toBeNull()
  values.set(pendingAgentKey('alice', 'b'), JSON.stringify(a))
  expect(readPendingAgent(storage, 'alice', 'b')).toBeNull()
  expect(values.get(pendingAgentKey('alice'))).toBe(JSON.stringify(a))
})
