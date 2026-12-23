import { createFileRoute } from '@tanstack/react-router'
import { EcommerceToolsPage } from '@/pages/admin/ecommerce/ecommerce-tools-page'

export const Route = createFileRoute('/_admin/ecommerce')({ component: EcommerceToolsPage })
