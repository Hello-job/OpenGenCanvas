import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { accountRequest, apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { saveCanvas } from '@/pages/canvas/services/canvases'
import type { CanvasBatch } from '@/types/canvas'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ error: 'invalid_input' }, { status: 400 })),
  )
})
afterEach(() => vi.unstubAllGlobals())

it('reports a rejected canvas save without asking for credentials or changing the retry status', async () => {
  await expect(saveCanvas('project', {} as CanvasBatch)).rejects.toMatchObject({
    status: 400,
    code: 'invalid_input',
    message: expect.stringContaining('画布保存失败'),
  })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('keeps credential instructions specific to the submitted form', async () => {
  expect(apiErrorMessage('invalid_input')).not.toMatch(/邮箱|密码/)
  await expect(accountRequest('image-tasks', {})).rejects.toThrow('请求内容不符合要求')
  await expect(accountRequest('auth/login', {})).rejects.toThrow('邮箱和密码')
  await expect(accountRequest('auth/forgot-password', {})).rejects.toThrow(/^请检查邮箱格式$/)
  for (const path of ['auth/password', 'auth/reset-password'])
    await expect(accountRequest(path, {})).rejects.toThrow('新密码格式')
})
