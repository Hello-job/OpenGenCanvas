import { loginHref, webHref } from '@opengencanvas/client/lib/auth/login-redirect'
import { createMiddleware, createStart, createCsrfMiddleware } from '@tanstack/react-start'
import { readSession } from '@/server/session'

const privatePages = createMiddleware().server(async ({ request, next }) => {
  let path: string
  try {
    path = decodeURIComponent(new URL(request.url).pathname)
  } catch {
    return new Response('Bad request', { status: 400 })
  }
  const admin = path === '/admin' || path.startsWith('/admin/')
  const privatePage = admin
  const headers = {
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': ['/', '/home', '/login', '/account'].includes(path)
      ? 'strict-origin-when-cross-origin'
      : 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  }
  if (privatePage) {
    try {
      const user = await readSession(request.headers.get('cookie'))
      if (!user)
        return new Response(null, {
          status: 302,
          headers: {
            ...headers,
            Location: loginHref(path + new URL(request.url).search),
          },
        })
      if (admin && user.role !== 'admin')
        return new Response(
          `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>无权访问 · OpenGenCanvas</title><body style="background:#111;color:#ddd;font-family:system-ui;padding:60px"><h1>无权访问</h1><a style="color:inherit" href="${webHref('/workbench')}">返回工作台</a></body></html>`,
          { status: 403, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } },
        )
    } catch {
      return new Response('账户服务暂时不可用，请稍后重试。', {
        status: 503,
        headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }
  }
  const result = await next()
  Object.entries(headers).forEach(([key, value]) => result.response.headers.set(key, value))
  return result
})
export const startInstance = createStart(() => ({
  requestMiddleware: [
    privatePages,
    createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' }),
  ],
}))
