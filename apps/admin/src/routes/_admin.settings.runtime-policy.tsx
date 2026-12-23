import { createFileRoute } from '@tanstack/react-router'
import { RuntimePolicyPage } from '@/pages/admin/settings/runtime-policy-page'

export const Route = createFileRoute('/_admin/settings/runtime-policy')({
  component: RuntimePolicyPage,
})
