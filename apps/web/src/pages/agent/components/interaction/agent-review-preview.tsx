import { ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MediaRequestCard } from '@/pages/agent/components/media/media-request-card'
import type { ReviewPreview } from '@/pages/agent/hooks/use-agent-review'

export function AgentReviewPreview({
  preview,
  userId,
  stale,
}: {
  preview: ReviewPreview
  userId: string
  stale: boolean
}) {
  if (preview.kind === 'media')
    return <MediaRequestCard request={preview.media} userId={userId} stale={stale} />
  if (preview.kind === 'code')
    return (
      <div className="flex flex-wrap gap-1">
        {preview.publication.files.map((file) => (
          <ButtonLink key={file.id} href={file.url} size="sm" variant="ghost">
            {file.path}
          </ButtonLink>
        ))}
      </div>
    )
  return (
    <div className="max-h-64 overflow-auto p-3 text-sm">
      <p className="font-medium">{preview.artifact.title}</p>
      <p className="whitespace-pre-wrap">{preview.artifact.content}</p>
    </div>
  )
}
