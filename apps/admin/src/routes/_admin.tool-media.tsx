import { createFileRoute } from '@tanstack/react-router'
import { ToolMediaPage } from '@/pages/admin/tool-media/tool-media-page'

export const Route = createFileRoute('/_admin/tool-media')({ component: ToolMediaPage })
