import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { ConnectionsPage } from '@/pages/connections/connections-page'

export const Route = createFileRoute('/connections')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  component: ConnectionsPage,
})
