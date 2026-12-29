// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { observeBrowserErrors } from '@opengencanvas/client/services/browser-errors'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('limits reports per tab and excludes exception content and referrers', () => {
  vi.useFakeTimers()
  const post = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', post)
  observeBrowserErrors('web')
  observeBrowserErrors('web')
  window.dispatchEvent(new ErrorEvent('error', { message: 'private', filename: 'private' }))
  window.dispatchEvent(new Event('unhandledrejection'))
  expect(post).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledWith(
    '/api/v1/system/browser-errors',
    expect.objectContaining({
      body: JSON.stringify({ app: 'web', kind: 'error' }),
      referrer: '',
      referrerPolicy: 'no-referrer',
      credentials: 'same-origin',
    }),
  )
  vi.advanceTimersByTime(30_000)
  window.dispatchEvent(new Event('unhandledrejection'))
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[1]?.[1]?.body).toBe(
    JSON.stringify({ app: 'web', kind: 'unhandledrejection' }),
  )
})
