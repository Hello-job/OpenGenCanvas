// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { UserAvatar } from '@opengencanvas/ui/components/auth/user-avatar'

it('keeps the same avatar after an email change and during server rendering', () => {
  const original = renderToStaticMarkup(<UserAvatar userId="user-a" name="old@example.com" />)
  const renamed = renderToStaticMarkup(<UserAvatar userId="user-a" name="new@example.com" />)
  expect(original).toContain('src="/avatars/soft-m-v1/thumbnails/blue.png"')
  expect(renamed).toContain('src="/avatars/soft-m-v1/thumbnails/blue.png"')
  expect(renamed).toContain('aria-label="new@example.com"')
})

it('falls back on a failed image and loads the next user image after switching accounts', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<UserAvatar userId="user-a" name="Alice@example.com" />))
    await act(async () => host.querySelector('img')!.dispatchEvent(new Event('error')))
    expect(host.querySelector('img')).toBeNull()
    expect(host.textContent).toBe('AL')
    expect(host.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Alice@example.com')

    await act(async () => root.render(<UserAvatar userId="user-b" name="Bob@example.com" />))
    expect(host.querySelector('img')?.getAttribute('src')).toBe(
      '/avatars/soft-m-v1/thumbnails/peach.png',
    )
  } finally {
    await act(async () => root.unmount())
  }
})
