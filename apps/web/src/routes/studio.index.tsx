import { createFileRoute } from '@tanstack/react-router'
import { StudioPage } from '@/pages/studio/studio-page'
export const Route = createFileRoute('/studio/')({ component: Page })
function Page() {
  const { user } = Route.useRouteContext()
  return <StudioPage user={user} />
}
