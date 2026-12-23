import { createFileRoute } from '@tanstack/react-router'
import { sitemapXml } from '@/lib/marketing/seo'
import { readPublicSite } from '@/server/marketing'

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: () =>
        new Response(sitemapXml(readPublicSite()), {
          headers: { 'Content-Type': 'application/xml; charset=utf-8' },
        }),
    },
  },
})
