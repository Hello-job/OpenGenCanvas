import { catalogSearch } from '@opengencanvas/client/lib/tool-catalog'
import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { ImageGeneratorPage } from '@/pages/tools/image-generator'

export const Route = createFileRoute('/tools/image-translate')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: catalogSearch,
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId } = Route.useSearch()
  return <ImageGeneratorPage user={user} scopeId={scopeId} initialTemplate="image-translate" />
}
