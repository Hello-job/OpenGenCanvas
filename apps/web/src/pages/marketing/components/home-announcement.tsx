import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { AnnouncementFeed } from '@opengencanvas/client/types/announcement'
import { AnnouncementBar } from '@opengencanvas/ui/components/platform/announcement-bar'
import { ANNOUNCEMENT_DISMISS_COOKIE } from '@/lib/marketing/announcement'
import { getHomeAnnouncement } from '@/services/api/marketing'

export function HomeAnnouncement({ initial }: { initial: AnnouncementFeed | null }) {
  const { data } = useQuery({
    queryKey: ['home-announcement', initial?.announcement?.id],
    queryFn: ({ signal }) => getHomeAnnouncement({ signal }),
    initialData: initial,
    gcTime: 0,
    refetchInterval: (query) => query.state.data?.refreshAfterMs ?? 60_000,
    refetchOnWindowFocus: 'always',
  })
  const [hiddenId, setHiddenId] = useState<string | null>(null)
  const id = data?.announcement?.id
  const expiresInMs = data?.announcement?.expiresInMs
  useEffect(() => {
    // The aligned refresh moves a distant expiry into the browser's timer range.
    if (!id || expiresInMs == null || expiresInMs > 2_147_483_647) return
    const timer = window.setTimeout(() => setHiddenId(id), expiresInMs)
    return () => window.clearTimeout(timer)
  }, [id, expiresInMs])
  if (!data?.announcement || !id || id === hiddenId) return null
  return (
    <AnnouncementBar
      content={data.announcement}
      onDismiss={() => {
        setHiddenId(id)
        const secure = window.location.protocol === 'https:' ? '; Secure' : ''
        document.cookie = `${ANNOUNCEMENT_DISMISS_COOKIE}=${encodeURIComponent(id)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
      }}
    />
  )
}
