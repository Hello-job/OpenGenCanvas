import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountRequest, registerCreditConfirmation } from '@opengencanvas/client/services/api/auth'
import { createImageToolTasks } from '@/lib/image-tool/services/image-tool'
import { createVideoToolTask } from '@/lib/video-tool/services/video-tool'
import { submitAgentRun } from '@/pages/agent/services/agent'
import {
  createAudioTask,
  createCanvasImageBatch,
  createImageTask,
  createVideoTask,
} from '@/services/api/image-generation'
import { cloneAudioVoice, previewAudioVoice } from '@/services/api/audio-voices'
import { createDigitalHumanTask } from '@/services/api/digital-human'
import { createVideoReverse } from '@/services/api/video-reverse'

const quote = {
  id: '11111111-1111-4111-8111-111111111111',
  amount: '1501',
  count: 2,
  reserveOnly: true,
  expiresAt: '2099-01-01T00:00:00Z',
}
const challenge = () =>
  Response.json({ error: 'credit_confirmation_required', confirmation: quote }, { status: 409 })
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  vi.unstubAllGlobals()
})

describe('前台创作', () => {
  it('发送和生成只提交一次，保留请求编号和已绑定报价', async () => {
    const input = { requestId: 'original', quoteId: 'bound' }
    const submitters = [
      submitAgentRun,
      createImageTask,
      createVideoTask,
      createAudioTask,
      createImageToolTasks,
      createVideoToolTask,
      cloneAudioVoice,
      previewAudioVoice,
      createDigitalHumanTask,
      createVideoReverse,
    ]
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async (path) =>
        Response.json({ ok: true }, { status: String(path).endsWith('/agent/runs') ? 202 : 201 }),
      )
    vi.stubGlobal('fetch', fetcher)
    for (const submit of submitters) {
      await expect(submit(input as never)).resolves.toEqual({ ok: true })
    }
    await createCanvasImageBatch(input.requestId, [])
    expect(fetcher).toHaveBeenCalledTimes(submitters.length + 1)
    for (const [, options] of fetcher.mock.calls) {
      expect(new Headers(options?.headers).get('X-OpenGenCanvas-Credit-Confirmation')).toBe(
        'submit',
      )
      expect(JSON.parse(String(options?.body)).requestId).toBe(input.requestId)
    }
    expect(fetcher.mock.calls[1][1]?.body).toBe(JSON.stringify(input))
  })

  it('不能直接受理时不弹窗、不自动同意或重发', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(challenge())
    vi.stubGlobal('fetch', fetcher)
    const confirm = vi.fn<() => Promise<boolean>>(async () => true)
    dispose = registerCreditConfirmation(confirm)
    await expect(createCanvasImageBatch('original', [])).rejects.toMatchObject({
      code: 'credit_confirmation_required',
    })
    expect(confirm).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

describe('兼容旧的两步积分确认', () => {
  it('按用户确认的批次原样提交，保留请求编号', async () => {
    const input = { requestId: 'original' }
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(Response.json({ ok: true }))
    vi.stubGlobal('fetch', fetcher)
    dispose = registerCreditConfirmation(async (pending) => {
      expect(pending).toEqual(quote)
      input.requestId = 'changed'
      return true
    })
    expect(await accountRequest('image-tasks', input)).toEqual({ ok: true })
    expect(fetcher.mock.calls[1][1]?.body).toBe(JSON.stringify({ requestId: 'original' }))
    expect(
      new Headers(fetcher.mock.calls[1][1]?.headers).get('X-OpenGenCanvas-Credit-Confirmation'),
    ).toBe(quote.id)
  })
  it('取消或中止时不提交', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(challenge())
    vi.stubGlobal('fetch', fetcher)
    dispose = registerCreditConfirmation(async () => false)
    await expect(accountRequest('image-tasks', {})).rejects.toMatchObject({
      code: 'credit_confirmation_cancelled',
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('报价变化不自动接受第二份报价', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => challenge())
    vi.stubGlobal('fetch', fetcher)
    const confirm = vi.fn<() => Promise<boolean>>(async () => true)
    dispose = registerCreditConfirmation(confirm)
    await expect(accountRequest('image-tasks', {})).rejects.toMatchObject({
      code: 'credit_confirmation_changed',
    })
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})
