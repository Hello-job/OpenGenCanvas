import { createFileRoute } from '@tanstack/react-router'
import { Route as AdminRoute } from '@/routes/_admin'
import { CreditPricesAdmin } from '@/pages/admin/pricing/credit-prices-page'
export const Route = createFileRoute('/_admin/credit-prices')({ component: Page })
function Page() {
  const { user } = AdminRoute.useRouteContext()
  return <CreditPricesAdmin userId={user.id} />
}
