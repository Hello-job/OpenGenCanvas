import type { AnnouncementFeed } from '@opengencanvas/client/types/announcement'
import { publicSiteFromUrl } from '@/lib/marketing/seo'

export function readPublicSite() {
  return publicSiteFromUrl(process.env.PUBLIC_URL)
}

export async function readHomeAnnouncement(dismissedId: string | undefined) {
  const base = process.env.API_INTERNAL_URL || 'http://127.0.0.1:8088'
  try {
    const response = await fetch(`${base}/api/v1/announcements/active`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    })
    if (!response.ok) return null
    const feed = (await response.json()) as AnnouncementFeed
    if (feed.announcement?.dismissible && feed.announcement.id === dismissedId) {
      return { ...feed, announcement: null }
    }
    return feed
  } catch {
    return null
  }
}
