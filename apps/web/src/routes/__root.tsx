import { SessionCheck } from '@/components/auth/session-check'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { createRootRoute, HeadContent, Link, Outlet, Scripts } from '@tanstack/react-router'
import styles from '@/styles/globals.css?url'
import { ThemeSync } from '@opengencanvas/ui/components/theme-sync'
import { createThemeInitScript } from '@opengencanvas/ui/lib/theme'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'OpenGenCanvas' },
      { name: 'robots', content: 'noindex,nofollow' },
    ],
    links: [
      { rel: 'stylesheet', href: styles },
      {
        rel: 'icon',
        type: 'image/x-icon',
        href: '/favicon.ico?v=opengencanvas-1',
        sizes: '16x16 32x32 48x48',
      },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg?v=opengencanvas-1', sizes: 'any' },
      {
        rel: 'apple-touch-icon',
        href: '/apple-touch-icon.png?v=opengencanvas-1',
        sizes: '180x180',
      },
    ],
  }),
  component: () => (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: createThemeInitScript('dark') }} />
        <HeadContent />
      </head>
      <body>
        <ThemeSync defaultPreference="dark" />
        <SessionCheck />
        <Outlet />
        <Scripts />
      </body>
    </html>
  ),
  notFoundComponent: () => (
    <main className="px-[30px] py-[60px] [&_h1]:mb-5 [&_h1]:text-sm">
      <h1>页面不存在</h1>
      <Link to="/workbench">返回工作台</Link>
    </main>
  ),
  errorComponent: ({ reset }) => (
    <main className="px-[30px] py-[60px] [&_h1]:mb-5 [&_h1]:text-sm">
      <Alert>
        <h1>页面加载失败</h1>
      </Alert>
      <Button variant="secondary" onClick={reset}>
        重试
      </Button>
    </main>
  ),
})
