// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ToastProvider, useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
vi.stubGlobal('matchMedia', () => ({
  matches: true,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
}))
afterEach(() => vi.useRealTimers())

it('moves feedback out of the form, deduplicates rerenders and retains retry actions', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const retry = vi.fn<() => void>()
  const latestRetry = vi.fn<() => void>()
  const view = (onRetry = retry) => (
    <ToastProvider>
      <form>
        <FormError>
          读取失败
          <button onClick={onRetry} type="button">
            重试
          </button>
        </FormError>
      </form>
    </ToastProvider>
  )
  try {
    await act(async () => root.render(view()))
    await act(async () => root.render(view(latestRetry)))
    expect(container.querySelector('form')?.textContent).toBe('')
    const notifications = document.querySelector('ol[aria-label="通知"]')!
    expect(notifications.querySelectorAll('li')).toHaveLength(1)
    expect(notifications.textContent).toContain('读取失败')
    const button = Array.from(notifications.querySelectorAll('button')).find(
      (node) => node.textContent === '重试',
    )!
    await act(async () => button.click())
    expect(latestRetry).toHaveBeenCalledOnce()
    expect(retry).not.toHaveBeenCalled()
    const dismiss = notifications.querySelector<HTMLButtonElement>('button[aria-label="关闭提示"]')!
    await act(async () => dismiss.click())
    // AnimatePresence may retain the exiting DOM briefly; the live stack has no duplicate.
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('shows active errors together in a dismissible dialog and drops resolved errors', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = (first: string, second: string) =>
    act(async () =>
      root.render(
        <ToastProvider modalErrors>
          <form>
            <FormError>{first}</FormError>
            <FormError>{second}</FormError>
          </form>
        </ToastProvider>,
      ),
    )
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]:not([inert])')
  try {
    await render('读取失败', '上传失败')
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1)
    expect(dialog()?.textContent).toContain('读取失败')
    expect(dialog()?.textContent).toContain('上传失败')
    expect(container.querySelector('form')?.textContent).toBe('')
    await render('', '上传失败')
    expect(dialog()?.textContent).not.toContain('读取失败')
    await act(async () => dialog()!.querySelector('button')!.click())
    await render('', '上传失败')
    expect(dialog()).toBeNull()
    await render('', '')
    await render('', '上传失败')
    expect(dialog()?.textContent).toContain('上传失败')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('keeps editor information in the toast stack and dismisses only the requested error', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  function Editor() {
    const notices = useNotifications()
    return (
      <button
        onClick={() => {
          notices.info('已创建闭合路径')
          notices.error('图层读取失败', { id: 'layer' })
          notices.error('编辑器保存失败')
          notices.dismiss('layer')
        }}
      >
        编辑
      </button>
    )
  }

  try {
    await act(async () =>
      root.render(
        <ToastProvider modalErrors>
          <Editor />
        </ToastProvider>,
      ),
    )
    await act(async () => container.querySelector('button')!.click())
    await act(async () => root.render(<ToastProvider modalErrors>{null}</ToastProvider>))
    const dialog = document.querySelector('[role="alertdialog"]')!
    expect(dialog.textContent).toContain('编辑器保存失败')
    expect(dialog.textContent).not.toContain('图层读取失败')
    expect(dialog.textContent).not.toContain('已创建闭合路径')
    expect(document.querySelector('ol[aria-label="通知"]')?.textContent).toContain('已创建闭合路径')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('keeps credit failures and their recovery actions out of the modal dialog', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const shortage = apiErrorMessage('credit_insufficient')
  const wallet = vi.fn<() => void>()
  function Editor() {
    const notices = useNotifications()
    return (
      <>
        <button
          onClick={() =>
            notices.info('本轮预算不足', {
              id: 'budget',
              action: { label: '查看钱包', onClick: wallet },
            })
          }
        >
          发送
        </button>
        <FormError>{shortage}</FormError>
      </>
    )
  }
  try {
    await act(async () =>
      root.render(
        <ToastProvider modalErrors transientErrors={new Set([shortage])}>
          <Editor />
        </ToastProvider>,
      ),
    )
    const send = container.querySelector('button')!
    send.focus()
    await act(async () => {
      send.click()
      send.click()
    })
    expect(document.activeElement).toBe(send)
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    const notifications = document.querySelector('ol[aria-label="通知"]')!
    expect(notifications.textContent).toContain(shortage)
    expect(notifications.querySelectorAll('li')).toHaveLength(2)
    const action = Array.from(notifications.querySelectorAll('button')).find(
      (button) => button.textContent === '查看钱包',
    )!
    await act(async () => action.click())
    expect(wallet).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
