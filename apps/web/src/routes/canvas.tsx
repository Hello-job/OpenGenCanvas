import { createFileRoute, Outlet } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
export const Route = createFileRoute('/canvas')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  ssr: false,
  component: Outlet,
})
