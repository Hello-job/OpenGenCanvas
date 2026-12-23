import { createFileRoute } from '@tanstack/react-router'
import { ForgotForm } from '@/pages/auth/forgot-password-page'
export const Route = createFileRoute('/forgot-password')({ component: ForgotForm })
