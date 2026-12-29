import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { CanvasIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { projectMessages } from '@/i18n/messages/projects'
import { listCanvases } from '@/pages/canvas/services/canvases'

function CanvasThumbnail({ id }: { id?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span
      aria-hidden
      className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-secondary text-muted-foreground"
    >
      {id && !failed ? (
        <img
          src={'/api/v1/image-assets/' + encodeURIComponent(id) + '?thumbnail=64'}
          alt=""
          width={20}
          height={20}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <CanvasIcon className="size-3.5" data-sidebar-icon="canvas" />
      )}
    </span>
  )
}
export function SidebarRecent({
  userId,
  scopeId,
  onNavigate,
}: {
  userId: string
  scopeId: string
  onNavigate: () => void
}) {
  const canvases = useQuery({
    queryKey: ['canvases', userId, scopeId],
    queryFn: () => listCanvases(scopeId),
    retry: false,
  })
  const row =
    'sidebar-icon-trigger flex h-8 min-w-0 items-center gap-2.5 rounded-lg px-2 text-soft hover:bg-nav-active hover:text-foreground focus-visible:bg-nav-active aria-[current=page]:bg-nav-active aria-[current=page]:font-medium'
  return (
    <nav aria-labelledby="sidebar-recent-projects">
      <h2 id="sidebar-recent-projects" className="flex h-8 items-center px-2 text-muted-foreground">
        {projectMessages.recentProjects}
      </h2>
      {canvases.isError ? (
        <Alert className="px-2">{canvases.error.message}</Alert>
      ) : (
        canvases.data?.canvases.slice(0, 5).map((canvas) => (
          <Link
            key={canvas.id}
            to="/canvas/$canvasId"
            params={{ canvasId: canvas.id }}
            onClick={onNavigate}
            className={row}
          >
            <CanvasThumbnail
              key={canvas.previewImageAssetId ?? canvas.id}
              id={canvas.previewImageAssetId}
            />
            <span className="truncate">{canvas.name}</span>
          </Link>
        ))
      )}
    </nav>
  )
}
