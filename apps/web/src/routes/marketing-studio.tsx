import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { marketingSearch } from '@/pages/creative-studios/utils/marketing-presets'
import { CreativeStudioPage } from '@/pages/creative-studios/creative-studio-page'
export const Route = createFileRoute('/marketing-studio')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: marketingSearch,
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const search = Route.useSearch()
  return (
    <CreativeStudioPage
      key={user.id + ':' + (search.scopeId ?? 'personal') + ':' + (search.preset ?? '')}
      studio="marketing"
      user={user}
      {...search}
    />
  )
}
