import { createFileRoute } from '@tanstack/react-router'
import { ResetForm } from '@/pages/auth/reset-password-page'
export const Route = createFileRoute('/reset-password')({ component: ResetForm })
