import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { AdminShell } from '@/layouts/admin-layout'
export const Route = createFileRoute('/_admin')({
  beforeLoad: () => requireUser(true),
  component: AdminShell,
})
