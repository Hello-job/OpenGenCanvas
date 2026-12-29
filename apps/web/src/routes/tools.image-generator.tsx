import { catalogSearch } from '@opengencanvas/client/lib/tool-catalog'
import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { ImageGeneratorPage } from '@/pages/tools/image-generator'

export const Route = createFileRoute('/tools/image-generator')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: (
    search: Record<string, unknown>,
  ): ReturnType<typeof catalogSearch> & { entry?: 'sidebar' | 'catalog' } => ({
    ...catalogSearch(search),
    entry: search.entry === 'sidebar' || search.entry === 'catalog' ? search.entry : undefined,
  }),
  component: Page,
})

function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId, entry } = Route.useSearch()
  return <ImageGeneratorPage user={user} scopeId={scopeId} sidebarEntry={!!entry} />
}
