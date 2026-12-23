import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { studioSearch } from '@openmera/client/lib/creative-studios'
import { CreativeStudioPage } from '@/pages/creative-studios/creative-studio-page'
export const Route = createFileRoute('/marketing-studio')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: studioSearch,
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const search = Route.useSearch()
  return (
    <CreativeStudioPage
      key={user.id + ':' + (search.scopeId ?? 'personal')}
      studio="marketing"
      user={user}
      {...search}
    />
  )
}
