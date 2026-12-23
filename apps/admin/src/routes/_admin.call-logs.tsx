import { createFileRoute } from '@tanstack/react-router'
import { Route as AdminRoute } from '@/routes/_admin'
import { CallLogsAdmin } from '@/pages/admin/call-logs/call-logs-page'

export const Route = createFileRoute('/_admin/call-logs')({ component: Page })

function Page() {
  const { user } = AdminRoute.useRouteContext()
  return <CallLogsAdmin userId={user.id} />
}
