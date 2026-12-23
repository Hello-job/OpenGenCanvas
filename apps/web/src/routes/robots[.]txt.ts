import { createFileRoute } from '@tanstack/react-router'
import { robotsText } from '@/lib/marketing/seo'
import { readPublicSite } from '@/server/marketing'

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: () =>
        new Response(robotsText(readPublicSite()), {
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
    },
  },
})
