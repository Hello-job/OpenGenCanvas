import { createFileRoute } from '@tanstack/react-router'
import { catalogSearch } from '@opengencanvas/client/lib/tool-catalog'
import { VideoEditingWorkspace } from '@/pages/tools/video-editor/workspace'

export const Route = createFileRoute('/tools/video-editor')({
  ssr: false,
  validateSearch: catalogSearch,
  component: LocalVideoEditor,
})

function LocalVideoEditor() {
  const { category, scopeId } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <VideoEditingWorkspace
      draftKey="local"
      onClose={
        category || scopeId
          ? () => void navigate({ to: '/ai-tools', search: { category, scopeId } })
          : undefined
      }
    />
  )
}
