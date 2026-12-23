import { Alert } from '@openmera/ui/components/ui/alert'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { webHref } from '@openmera/client/lib/auth/login-redirect'
import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import styles from '@/styles/globals.css?url'
import { ThemeSync } from '@openmera/ui/components/theme-sync'
import { createThemeInitScript } from '@openmera/ui/lib/theme'

const themeInitScript = createThemeInitScript('light')

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'color-scheme', content: 'light dark' },
      { title: '管理后台 · OpenGenCanvas' },
      { name: 'robots', content: 'noindex,nofollow' },
    ],
    links: [
      { rel: 'stylesheet', href: styles },
      {
        rel: 'icon',
        type: 'image/x-icon',
        href: '/admin/favicon.ico?v=mera-1',
        sizes: '16x16 32x32 48x48',
      },
      { rel: 'icon', type: 'image/svg+xml', href: '/admin/favicon.svg?v=mera-1', sizes: 'any' },
      {
        rel: 'apple-touch-icon',
        href: '/admin/apple-touch-icon.png?v=mera-1',
        sizes: '180x180',
      },
    ],
  }),
  component: () => (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <HeadContent />
      </head>
      <body>
        <ThemeSync defaultPreference="light" />
        <Outlet />
        <Scripts />
      </body>
    </html>
  ),
  notFoundComponent: () => (
    <main className="px-[30px] py-[60px] [&_h1]:mb-5 [&_h1]:text-sm">
      <h1>页面不存在</h1>
      <a href={webHref('/workbench')}>返回工作台</a>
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
