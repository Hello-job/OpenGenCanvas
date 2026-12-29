export type PublicSite = { origin: string | null }

export const marketingTitle = 'OpenGenCanvas — AI 图片、视频与画布创作'
export const marketingDescription =
  'OpenGenCanvas 将 AI 图片生成、视频生成、商品视觉、Agent、创作画布与 3D 导演台集中在一个创作工作台。'
export const marketingImage = '/marketing/opengencanvas/hero-v1.webp'

// Only configured public HTTPS origins are eligible for indexing. Never trust request Host.
export function publicSiteFromUrl(value: string | undefined): PublicSite {
  try {
    const url = new URL(value ?? '')
    const host = url.hostname
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/' ||
      !host.includes('.') ||
      /^[\d.]+$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/.test(host)
    )
      return { origin: null }
    return { origin: url.origin }
  } catch {
    return { origin: null }
  }
}

export function marketingHead({ origin }: PublicSite) {
  const meta = [
    { title: marketingTitle },
    {
      name: 'robots',
      content: origin ? 'index,follow,max-image-preview:large' : 'noindex,nofollow',
    },
    { name: 'description', content: marketingDescription },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: 'OpenGenCanvas' },
    { property: 'og:title', content: marketingTitle },
    { property: 'og:description', content: marketingDescription },
    { property: 'og:locale', content: 'zh_CN' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: marketingTitle },
    { name: 'twitter:description', content: marketingDescription },
    ...(origin
      ? [
          { property: 'og:url', content: `${origin}/` },
          { property: 'og:image', content: `${origin}${marketingImage}` },
          { property: 'og:image:width', content: '1774' },
          { property: 'og:image:height', content: '887' },
          { property: 'og:image:alt', content: 'OpenGenCanvas 创作平台' },
          { name: 'twitter:image', content: `${origin}${marketingImage}` },
        ]
      : []),
  ]
  return {
    meta,
    links: [
      ...(origin ? [{ rel: 'canonical', href: `${origin}/` }] : []),
      { rel: 'preload', as: 'image', href: marketingImage },
    ],
    scripts: origin
      ? [
          {
            type: 'application/ld+json',
            children: JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'WebSite',
                  '@id': `${origin}/#website`,
                  name: 'OpenGenCanvas',
                  url: `${origin}/`,
                  inLanguage: 'zh-CN',
                },
                {
                  '@type': 'WebApplication',
                  '@id': `${origin}/#application`,
                  name: 'OpenGenCanvas',
                  url: `${origin}/`,
                  description: marketingDescription,
                  applicationCategory: 'MultimediaApplication',
                  operatingSystem: 'Web',
                  inLanguage: 'zh-CN',
                },
              ],
            }).replace(/</g, '\\u003c'),
          },
        ]
      : [],
  }
}

export function robotsText(site: PublicSite) {
  if (!site.origin) return 'User-agent: *\nDisallow: /\n'
  const privatePaths = [
    '/api/',
    '/_server/',
    '/admin',
    '/workbench',
    '/account',
    '/login',
    '/forgot-password',
    '/reset-password',
    '/forbidden',
    '/canvas',
    '/agent',
    '/studio',
    '/teams',
    '/tools/',
    '/credits',
    '/connections',
    '/integrations',
    '/connect/',
  ]
  return `User-agent: *\nAllow: /\n${privatePaths.map((path) => `Disallow: ${path}`).join('\n')}\n\nSitemap: ${site.origin}/sitemap.xml\n`
}

export function sitemapXml(site: PublicSite) {
  const entry = site.origin ? `<url><loc>${site.origin}/</loc></url>` : ''
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entry}</urlset>\n`
}
