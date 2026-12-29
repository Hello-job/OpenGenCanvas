import { webLoginPath } from '@opengencanvas/client/lib/auth/login-redirect'
import { createMiddleware, createStart, createCsrfMiddleware } from '@tanstack/react-start'
import { readSession } from '@/server/session'

const privatePages = createMiddleware().server(async ({ request, next }) => {
  let path: string
  try {
    path = decodeURIComponent(new URL(request.url).pathname)
  } catch {
    return new Response('Bad request', { status: 400 })
  }
  const privatePage = path === '/account' || path === '/canvas' || path.startsWith('/canvas/')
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
          headers: { ...headers, Location: webLoginPath(path, new URL(request.url).search) },
        })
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
