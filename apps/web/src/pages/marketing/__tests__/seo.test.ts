import { describe, expect, it } from 'vitest'
import { marketingHead, publicSiteFromUrl, robotsText, sitemapXml } from '@/lib/marketing/seo'

const site = publicSiteFromUrl('https://create.opengencanvas.ai')

describe('public website indexing', () => {
  it.each([
    undefined,
    '',
    'http://localhost:3032',
    'https://localhost',
    'https://127.0.0.1',
    'https://192.168.1.2',
    'https://preview.local',
    'https://site.test',
    'https://user:password@create.opengencanvas.ai',
    'https://create.opengencanvas.ai/path',
    'https://create.opengencanvas.ai/?token=secret',
  ])('does not publish an unconfigured, local or malformed origin: %s', (value) => {
    const parsed = publicSiteFromUrl(value)
    expect(parsed.origin).toBeNull()
    expect(robotsText(parsed)).toBe('User-agent: *\nDisallow: /\n')
    expect(sitemapXml(parsed)).not.toContain('<loc>')
    expect(marketingHead(parsed).meta).toContainEqual({
      name: 'robots',
      content: 'noindex,nofollow',
    })
  })

  it('uses the configured origin and one canonical homepage without private or empty pages', () => {
    const head = marketingHead(site)
    expect(head.meta).toContainEqual({ property: 'og:site_name', content: 'OpenGenCanvas' })
    const entities = JSON.parse(head.scripts[0].children)['@graph']
    expect(entities.map((entity: { name: string }) => entity.name)).toEqual([
      'OpenGenCanvas',
      'OpenGenCanvas',
    ])
    expect(head.links).toContainEqual({
      rel: 'canonical',
      href: 'https://create.opengencanvas.ai/',
    })
    expect(sitemapXml(site)).toContain('<loc>https://create.opengencanvas.ai/</loc>')
    expect(sitemapXml(site).match(/<loc>/g)).toHaveLength(1)
    expect(robotsText(site)).toContain('Disallow: /admin')
    expect(robotsText(site)).toContain('Disallow: /canvas')
    expect(robotsText(site)).toContain('Sitemap: https://create.opengencanvas.ai/sitemap.xml')
    expect(head.meta).toContainEqual({
      property: 'og:image',
      content: 'https://create.opengencanvas.ai/marketing/opengencanvas/hero-v1.webp',
    })
  })

  it('keeps the workbench private and lets crawlers follow the former homepage redirect', () => {
    expect(robotsText(site)).toContain('Disallow: /workbench\n')
    expect(robotsText(site)).not.toContain('Disallow: /home')
    expect(sitemapXml(site)).not.toMatch(/\/workbench|\/home/)
  })

  it('publishes only truthful website/application schema without ratings, prices or invented content', () => {
    const schema = JSON.parse(marketingHead(site).scripts[0].children)
    expect(schema['@graph'].map((entry: { '@type': string }) => entry['@type'])).toEqual([
      'WebSite',
      'WebApplication',
    ])
    expect(JSON.stringify(schema)).not.toMatch(
      /aggregateRating|offers|Article|Review|Magnific|Freepik/,
    )
  })
})
