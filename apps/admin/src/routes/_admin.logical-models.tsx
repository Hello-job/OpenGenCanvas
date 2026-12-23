import { createFileRoute } from '@tanstack/react-router'
import { LogicalModelsPage } from '@/pages/admin/routing/logical-models-page'
import { Route as AdminRoute } from '@/routes/_admin'

export const Route = createFileRoute('/_admin/logical-models')({ component: Page })

function Page() {
  const { user } = AdminRoute.useRouteContext()
  return <LogicalModelsPage userId={user.id} />
}
