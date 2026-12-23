import { Generator, getConfig } from '@tanstack/router-generator'

// Both Start apps use the same router and start entries. Generate their type
// registration even when tsc runs before Vite has ever started.
const root = process.cwd()
const config = getConfig(
  {
    routeTreeFileFooter: [
      "import type { getRouter } from './router.tsx'",
      "import type { startInstance } from './start.ts'",
      "declare module '@tanstack/react-start' {",
      '  interface Register {',
      '    ssr: true',
      '    router: Awaited<ReturnType<typeof getRouter>>',
      '    config: Awaited<ReturnType<typeof startInstance.getOptions>>',
      '  }',
      '}',
    ],
  },
  root,
)
await new Generator({ config, root }).run()
