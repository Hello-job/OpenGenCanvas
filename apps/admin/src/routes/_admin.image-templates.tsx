import { createFileRoute } from '@tanstack/react-router'
import { ImageTemplatesPage } from '@/pages/admin/image-templates/image-templates-page'

export const Route = createFileRoute('/_admin/image-templates')({ component: ImageTemplatesPage })
