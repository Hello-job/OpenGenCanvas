import { createFileRoute, Outlet } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
export const Route = createFileRoute('/teams')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  component: Outlet,
})
