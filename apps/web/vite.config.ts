import { defineConfig, loadEnv, type Connect } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'
import { fileURLToPath } from 'node:url'
import typegpu from 'unplugin-typegpu/vite'

export default defineConfig(({ command, mode }) => {
  const env = {
    ...loadEnv(mode, fileURLToPath(new URL('../..', import.meta.url)), ''),
    ...process.env,
  }
  return {
    define: {
      'import.meta.env.VITE_WEB_ORIGIN': JSON.stringify(
        env.PUBLIC_URL || (command === 'serve' ? 'http://127.0.0.1:3030' : ''),
      ),
      'import.meta.env.VITE_ADMIN_ORIGIN': JSON.stringify(
        env.ADMIN_PUBLIC_URL || (command === 'serve' ? 'http://127.0.0.1:3031' : ''),
      ),
    },
    publicDir: '.public',
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/core'] },
    server: {
      strictPort: true,
      proxy: {
        '/api/v1/realtime/connection/websocket': {
          target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8088',
          ws: true,
        },
      },
    },
    plugins: [
      typegpu(),
      tailwind(),
      tanstackStart(),
      nitro({
        preset: 'node-server',
        publicAssets: [{ dir: '.public' }],
        // Nitro owns the Vite request handler. Production routing belongs to Caddy.
        routeRules:
          command === 'serve'
            ? {
                '/api/**': {
                  proxy: `${process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8088'}/api/**`,
                },
                '/.well-known/**': {
                  proxy: `${process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8088'}/.well-known/**`,
                },
              }
            : {},
      }),
      {
        name: 'opengencanvas:cancelled-api-request',
        apply: 'serve',
        enforce: 'post',
        configureServer(server) {
          return () => {
            // Nitro forwards an interrupted request body to Connect. A client
            // cancellation must not send a dev error overlay to every open tab.
            const handleAbort: Connect.ErrorHandleFunction = (
              error: NodeJS.ErrnoException,
              req,
              res,
              next,
            ) => {
              if (
                req.url?.startsWith('/api/') &&
                req.aborted &&
                error.code === 'ECONNRESET' &&
                error.message === 'aborted'
              ) {
                res.destroy()
                return
              }
              next(error)
            }
            server.middlewares.use(handleAbort)
          }
        },
      },
      react(),
    ],
  }
})
