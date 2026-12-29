import { expect, it } from 'vitest'
import {
  agentOriginalDraft,
  agentRecoveryParts,
  agentRecoveryMedia,
} from '@/pages/agent/utils/recovery'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

it('restores original image/node and document references without resending the original request', () => {
  const image = {
    type: 'image',
    assetId: '7ae00000-0000-4000-8000-000000000011',
    nodeId: '7ae00000-0000-4000-8000-000000000012',
  }
  const file = { type: 'file', fileId: '7ae00000-0000-4000-8000-000000000013' }
  const detail = {
    run: { turn: 3 },
    messages: [
      {
        role: 'user',
        content: { parts: [{ type: 'text', text: '原始需求' }, image, file, image] },
      },
    ],
  } as unknown as AgentRunDetail
  const parts = agentRecoveryParts(detail)
  expect(parts.slice(1)).toEqual([image, file, image])
  expect(parts[0]).toMatchObject({ type: 'text', text: expect.stringContaining('第 3 轮') })
  expect(parts[0]).not.toMatchObject({ text: expect.stringContaining('原始需求') })
  expect(detail.messages[0].content.parts).toEqual([
    { type: 'text', text: '原始需求' },
    image,
    file,
    image,
  ])
})

it('refuses corrupt original references instead of silently dropping them', () => {
  const detail = {
    run: { turn: 1 },
    messages: [{ role: 'user', content: { parts: [{ type: 'image', assetId: 'invalid' }] } }],
  } as unknown as AgentRunDetail
  expect(() => agentRecoveryParts(detail)).toThrow('原始引用无法读取')
  expect(() => agentOriginalDraft(detail)).toThrow('原始引用无法读取')
})

it('carries the failed turn into a fresh editable draft with the original reference order', () => {
  const first = '7ae00000-0000-4000-8000-000000000011'
  const second = '7ae00000-0000-4000-8000-000000000012'
  const parts = [
    { type: 'text', text: '整理素材' },
    { type: 'image', assetId: first },
    { type: 'image', assetId: second },
  ]
  const detail = {
    run: {
      turn: 2,
      modelId: 'chat-model',
      skillId: 'selected-skill',
      mediaOptions: {
        permissionMode: 'manual',
        imageModels: [],
        context: { canvasId: 'previous-canvas' },
        followup: { requestId: 'previous-request' },
      },
    },
    messages: [{ role: 'user', content: { parts, imageOrder: [second, first] } }],
  } as unknown as AgentRunDetail
  expect(agentOriginalDraft(detail)).toMatchObject({
    text: '整理素材[image 2][image 1]',
    parts,
    imageOrder: [second, first],
    modelId: 'chat-model',
    skillId: 'selected-skill',
    mediaOptions: { imageModels: [], context: undefined, followup: undefined },
  })
  expect(agentOriginalDraft(detail)).not.toHaveProperty('sessionId')
  expect(agentOriginalDraft(detail)).not.toHaveProperty('requestId')
})

it('preserves legacy model choices and never enables unselected models on continuation', () => {
  const image = { id: 'image-model', revision: 'old-revision' }
  expect(agentRecoveryMedia({ permissionMode: 'manual', image })).toMatchObject({
    imageModels: [image],
    videoModels: [],
  })
  expect(agentRecoveryMedia({ permissionMode: 'manual', image, imageModels: [] })).toMatchObject({
    imageModels: [],
    videoModels: [],
  })
  expect(agentRecoveryMedia()).toEqual({
    permissionMode: 'manual',
    imageModels: [],
    videoModels: [],
    audioModels: [],
  })
})
