import { createServerFn } from '@tanstack/react-start'
import { getCookie, getRequestHeader, setResponseHeader } from '@tanstack/react-start/server'
import { ANNOUNCEMENT_DISMISS_COOKIE } from '@/lib/marketing/announcement'

export const getMarketingHome = createServerFn({ method: 'GET' }).handler(async () => {
  const { readHomeAnnouncement, readPublicSite } = await import('@/server/marketing')
  const { readSession } = await import('@/server/session')
  setResponseHeader('Cache-Control', 'private, no-store')
  const [announcement, user] = await Promise.all([
    readHomeAnnouncement(getCookie(ANNOUNCEMENT_DISMISS_COOKIE)),
    // The public page can still render if the optional account lookup is unavailable.
    getCookie('opengencanvas_session')
      ? readSession(getRequestHeader('cookie') ?? null).catch(() => null)
      : null,
  ])
  return { site: readPublicSite(), announcement, signedIn: Boolean(user) }
})

export const getHomeAnnouncement = createServerFn({ method: 'GET' }).handler(async () => {
  const { readHomeAnnouncement } = await import('@/server/marketing')
  setResponseHeader('Cache-Control', 'private, no-store')
  return readHomeAnnouncement(getCookie(ANNOUNCEMENT_DISMISS_COOKIE))
})
