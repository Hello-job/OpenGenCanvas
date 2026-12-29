// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { GoogleSignIn } from '@/pages/auth/components/google-sign-in'
import {
  beginGoogle,
  completeGoogle,
  getAuthOptions,
  hasCurrentSession,
} from '@/services/api/google-auth'
import {
  googleAutoSignInAllowed,
  loadGoogleIdentity,
} from '@opengencanvas/client/lib/auth/google-identity'
import type {
  GoogleCredentialResponse,
  GoogleIdentity,
} from '@opengencanvas/client/types/google-identity'

vi.mock('@/services/api/google-auth', () => ({
  getAuthOptions: vi.fn<typeof getAuthOptions>(),
  beginGoogle: vi.fn<typeof beginGoogle>(),
  completeGoogle: vi.fn<typeof completeGoogle>(),
  hasCurrentSession: vi.fn<typeof hasCurrentSession>(),
}))
vi.mock('@opengencanvas/client/lib/auth/google-identity', () => ({
  loadGoogleIdentity: vi.fn<typeof loadGoogleIdentity>(),
  googleAutoSignInAllowed: vi.fn<typeof googleAutoSignInAllowed>(),
  allowGoogleAutoSignIn: vi.fn<() => void>(),
}))

let host: HTMLDivElement
let root: Root
let callback: (response: GoogleCredentialResponse) => void
let options: Parameters<GoogleIdentity['initialize']>[0]
let sdk: GoogleIdentity

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  sdk = {
    initialize: vi.fn<GoogleIdentity['initialize']>((value) => {
      options = value
      callback = value.callback
    }),
    renderButton: vi.fn<GoogleIdentity['renderButton']>(),
    prompt: vi.fn<GoogleIdentity['prompt']>(),
    cancel: vi.fn<GoogleIdentity['cancel']>(),
    disableAutoSelect: vi.fn<GoogleIdentity['disableAutoSelect']>(),
  }
  vi.mocked(getAuthOptions).mockResolvedValue({
    passwordResetByEmail: false,
    registrationEnabled: false,
    googleClientId: 'test-client.apps.googleusercontent.com',
  })
  vi.mocked(beginGoogle).mockResolvedValue({ nonce: 'nonce-from-the-server' })
  vi.mocked(hasCurrentSession).mockResolvedValue(false)
  vi.mocked(loadGoogleIdentity).mockResolvedValue(sdk)
  vi.mocked(googleAutoSignInAllowed).mockReturnValue(true)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

it('does not load Google or issue a nonce when disabled or already signed in', async () => {
  vi.mocked(getAuthOptions).mockResolvedValue({
    passwordResetByEmail: false,
    registrationEnabled: false,
    googleClientId: '',
  })
  await act(async () => root.render(<GoogleSignIn />))
  expect(loadGoogleIdentity).not.toHaveBeenCalled()
  expect(beginGoogle).not.toHaveBeenCalled()
  vi.mocked(getAuthOptions).mockResolvedValue({
    passwordResetByEmail: false,
    registrationEnabled: false,
    googleClientId: 'test-client.apps.googleusercontent.com',
  })
  vi.mocked(hasCurrentSession).mockResolvedValue(true)
  await act(async () => root.render(<GoogleSignIn mode="one-tap" />))
  expect(loadGoogleIdentity).not.toHaveBeenCalled()
  expect(beginGoogle).not.toHaveBeenCalled()
})

it('uses the server nonce and accepts only one credential callback while submitting', async () => {
  const success = vi.fn<() => void>()
  let resolve!: (value: { configured: boolean }) => void
  vi.mocked(completeGoogle).mockReturnValue(
    new Promise((done) => {
      resolve = done
    }),
  )
  await act(async () => root.render(<GoogleSignIn onSuccess={success} />))
  expect(options.nonce).toBe('nonce-from-the-server')
  expect(options.auto_select).toBe(true)
  expect(sdk.prompt).toHaveBeenCalledTimes(1)
  await act(async () => {
    callback({ credential: 'test-only-token' })
    callback({ credential: 'test-only-token' })
  })
  expect(completeGoogle).toHaveBeenCalledTimes(1)
  expect(completeGoogle).toHaveBeenCalledWith('login', 'test-only-token')
  expect(host.querySelector('[aria-busy]')?.getAttribute('aria-busy')).toBe('true')
  await act(async () => resolve({ configured: true }))
  expect(success).toHaveBeenCalledTimes(1)
})

it('binds explicitly, reports failures and retries only after the user asks', async () => {
  const success = vi.fn<() => void>(),
    busy = vi.fn<(value: boolean) => void>()
  vi.mocked(completeGoogle).mockRejectedValue(new Error('绑定冲突'))
  await act(async () =>
    root.render(
      <ToastProvider>
        <GoogleSignIn mode="bind" onSuccess={success} onBusyChange={busy} />
      </ToastProvider>,
    ),
  )
  expect(options.auto_select).toBe(false)
  expect(sdk.prompt).not.toHaveBeenCalled()
  await act(async () => callback({ credential: 'test-only-token' }))
  expect(completeGoogle).toHaveBeenCalledWith('bind', 'test-only-token')
  expect(success).not.toHaveBeenCalled()
  const toast = document.querySelector('[aria-label="通知"]')!
  expect(toast.textContent).toContain('Google 账号绑定失败。绑定冲突')
  expect(host.textContent).not.toContain('绑定冲突')
  expect(busy.mock.calls).toEqual([[true], [false]])
  expect(beginGoogle).toHaveBeenCalledTimes(1)
  await act(async () =>
    Array.from(toast.querySelectorAll('button'))
      .find((button) => button.textContent === '重试')!
      .click(),
  )
  expect(beginGoogle).toHaveBeenCalledTimes(2)
  expect(completeGoogle).toHaveBeenCalledTimes(1)
})

it('keeps the login page button-only immediately after explicit sign-out', async () => {
  vi.mocked(googleAutoSignInAllowed).mockReturnValue(false)
  await act(async () => root.render(<GoogleSignIn />))
  expect(options.auto_select).toBe(false)
  expect(sdk.prompt).not.toHaveBeenCalled()
  expect(sdk.renderButton).toHaveBeenCalledTimes(1)
})

it('resizes the auth card button without issuing a new Google challenge', async () => {
  let width = 382
  let onResize = () => {}
  const disconnect = vi.fn<() => void>()
  const measureWidth = vi
    .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
    .mockImplementation(() => width)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        onResize = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )

  try {
    await act(async () => root.render(<GoogleSignIn placement="auth-card" />))
    expect(sdk.renderButton).toHaveBeenLastCalledWith(
      expect.any(HTMLDivElement),
      expect.objectContaining({ width: 382 }),
    )

    width = 290
    await act(async () => onResize())
    expect(sdk.renderButton).toHaveBeenLastCalledWith(
      expect.any(HTMLDivElement),
      expect.objectContaining({ width: 290 }),
    )
    expect(sdk.initialize).toHaveBeenCalledTimes(1)
    expect(beginGoogle).toHaveBeenCalledTimes(1)
    await act(async () => root.render(null))
    expect(disconnect).toHaveBeenCalledTimes(1)
  } finally {
    measureWidth.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('offers One Tap on the homepage after sign-out and waits for an account choice', async () => {
  vi.mocked(googleAutoSignInAllowed).mockReturnValue(false)
  const success = vi.fn<() => void>()
  await act(async () => root.render(<GoogleSignIn mode="one-tap" onSuccess={success} />))
  expect(options.auto_select).toBe(false)
  expect(options.nonce).toBe('nonce-from-the-server')
  expect(sdk.prompt).toHaveBeenCalledTimes(1)
  expect(sdk.renderButton).not.toHaveBeenCalled()
  expect(completeGoogle).not.toHaveBeenCalled()
  await act(async () => callback({ credential: 'test-only-token' }))
  expect(completeGoogle).toHaveBeenCalledWith('login', 'test-only-token')
  expect(success).toHaveBeenCalledTimes(1)
})
