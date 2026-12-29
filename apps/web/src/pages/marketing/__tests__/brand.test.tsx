// @vitest-environment jsdom
import { existsSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MarketingPage } from '@/pages/marketing/marketing-page'
import { demo, exampleMedia, models } from '@/pages/marketing/content'
import { marketingImage } from '@/lib/marketing/seo'
import {
  creditOptions,
  originals,
  productTabs,
  quickActions,
  tools,
} from '@/i18n/messages/marketing'
import { findImageShortcut, findVideoWorkflow } from '@opengencanvas/client/lib/tool-catalog'

vi.mock('@/services/api/marketing', () => ({ getHomeAnnouncement: async () => null }))
vi.mock('@/pages/auth/components/google-sign-in', () => ({ GoogleSignIn: () => null }))

it.each([true, false])(
  'renders an OpenGenCanvas homepage with only local destinations (signed in: %s)',
  (signedIn) => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <MarketingPage announcement={null} signedIn={signedIn} />
      </QueryClientProvider>,
    )
    expect(html).not.toMatch(
      /magnific\b|freepik|lovart|dreamina|libtv|250M\+|unlimited generations/i,
    )
    const page = new DOMParser().parseFromString(html, 'text/html')
    expect(page.querySelector('#faq')?.textContent).toContain(
      'What can I create with OpenGenCanvas?',
    )
    expect(page.querySelector('#models')?.textContent).toContain('MiniMax')
    const hrefs = [
      ...Array.from(page.links, (link) => link.getAttribute('href') ?? ''),
      ...[
        ...tools,
        ...quickActions,
        ...productTabs,
        ...creditOptions.teams,
        ...creditOptions.individual,
      ].map((item) => item.href),
    ]
    const invalidLinks = [...new Set(hrefs)].filter((href) => {
      const url = new URL(href, 'https://opengencanvas.test/')
      if (!href || url.origin !== 'https://opengencanvas.test') return true
      if (url.hash && !page.getElementById(url.hash.slice(1))) return true
      if (url.searchParams.has('tool') && !findImageShortcut(url.searchParams.get('tool')))
        return true
      if (url.searchParams.has('workflow') && !findVideoWorkflow(url.searchParams.get('workflow')))
        return true
      const route = url.pathname === '/' ? 'index' : url.pathname.slice(1).replaceAll('/', '.')
      return !['.tsx', '.index.tsx'].some((ext) => existsSync('src/routes/' + route + ext))
    })
    expect(invalidLinks).toEqual([])
    const assets = [
      marketingImage,
      demo.src,
      demo.poster,
      ...originals.flatMap((item) => Object.values(exampleMedia(item.id))),
      ...productTabs.flatMap((tab) =>
        tab.items.flatMap((item) => Object.values(exampleMedia(item.clip))),
      ),
      ...models.flatMap((model) => Object.values(model.preview)),
      ...Array.from(page.querySelectorAll('main [src], main [poster]')).flatMap((node) => [
        node.getAttribute('src'),
        node.getAttribute('poster'),
      ]),
    ]
    const missingAssets = [...new Set(assets)].filter(
      (asset) =>
        asset && !['public', '../../packages/ui/public'].some((root) => existsSync(root + asset)),
    )
    expect(missingAssets).toEqual([])
  },
)
