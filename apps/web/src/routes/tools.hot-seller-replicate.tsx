import { catalogSearch } from '@openmera/client/lib/tool-catalog'
import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { ProductSetPage } from '@/pages/tools/product-set/product-set-page'

export const Route = createFileRoute('/tools/hot-seller-replicate')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: catalogSearch,
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId } = Route.useSearch()
  return <ProductSetPage user={user} scopeId={scopeId} tool="hot-seller-replicate" />
}
