import { createFileRoute } from '@tanstack/react-router'
import { StudioWorkspace } from '@/pages/studio/studio-workspace'
export const Route = createFileRoute('/studio/$projectId')({ component: Page })
function Page() {
  const { user } = Route.useRouteContext(),
    { projectId } = Route.useParams()
  return <StudioWorkspace key={projectId} projectId={projectId} userId={user.id} />
}
