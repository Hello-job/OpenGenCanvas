import { defineConfig, loadEnv } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ command, mode }) => {
  const env = {
    ...loadEnv(mode, fileURLToPath(new URL('../..', import.meta.url)), ''),
    ...process.env,
  }
  const consoleUrl = env.NEW_API_CONSOLE_URL ? new URL(env.NEW_API_CONSOLE_URL) : null
  if (
    consoleUrl &&
    (consoleUrl.username ||
      consoleUrl.password ||
      consoleUrl.search ||
      consoleUrl.hash ||
      consoleUrl.pathname !== '/' ||
      !(
        consoleUrl.protocol === 'https:' ||
        (consoleUrl.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '[::1]'].includes(consoleUrl.hostname))
      ))
  ) {
    throw new Error('NEW_API_CONSOLE_URL must be an HTTPS or loopback origin')
  }
  return {
    // Routes keep /admin; assets and server functions belong exclusively to this service.
    base: '/admin/',
    define: {
      'import.meta.env.VITE_NEW_API_CONSOLE': JSON.stringify(consoleUrl?.origin ?? ''),
      'import.meta.env.VITE_WEB_ORIGIN': JSON.stringify(
        env.PUBLIC_URL || (command === 'serve' ? 'http://127.0.0.1:3030' : ''),
      ),
      'import.meta.env.VITE_ADMIN_ORIGIN': JSON.stringify(
        env.ADMIN_PUBLIC_URL || (command === 'serve' ? 'http://127.0.0.1:3031' : ''),
      ),
    },
    publicDir: '.public',
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      strictPort: true,
      hmr: { path: '_hmr' },
    },
    plugins: [
      {
        name: 'admin-startup-url',
        apply: 'serve',
        configureServer(server) {
          const printUrls = server.printUrls.bind(server)
          server.printUrls = () => {
            printUrls()
            const url = server.resolvedUrls?.local[0] ?? server.resolvedUrls?.network[0]
            if (url) server.config.logger.info(`  ➜  管理后台  ${url}`)
          }
        },
      },
      tailwind(),
      tanstackStart(),
      nitro({
        preset: 'node-server',
        baseURL: '/admin/',
        publicAssets: [{ dir: '.public' }],
        routeRules:
          command === 'serve'
            ? {
                '/api/**': { proxy: `${env.API_PROXY_TARGET || 'http://127.0.0.1:8088'}/api/**` },
              }
            : {},
      }),
      react(),
    ],
  }
})
