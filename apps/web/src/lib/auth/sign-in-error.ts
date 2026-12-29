import { loginReturnTo, webHref } from '@opengencanvas/client/lib/auth/login-redirect'
import { APIError } from '@opengencanvas/client/services/api/auth'

export function signInError(cause: unknown, operation: string) {
  if (cause instanceof APIError && cause.code === 'forbidden') {
    const { origin, search } = window.location
    const login = new URL(webHref('/login'), origin)
    if (login.origin !== origin && origin !== import.meta.env.VITE_ADMIN_ORIGIN) {
      const returnTo = loginReturnTo(new URLSearchParams(search).get('returnTo'))
      if (returnTo) login.searchParams.set('returnTo', returnTo)
      return {
        message: `${operation}失败。当前网址与配置的登录地址 ${login.origin} 不一致。`,
        action: { label: '打开登录页', onClick: () => window.location.assign(login.href) },
      }
    }
    return { message: `${operation}请求被服务端拒绝，请联系管理员核对登录权限和请求来源。` }
  }
  if (cause instanceof TypeError) return { message: `${operation}失败，请检查网络连接后重试。` }
  const detail = cause instanceof Error ? cause.message : '请稍后重试'
  return { message: detail.startsWith(operation) ? detail : `${operation}失败。${detail}` }
}
