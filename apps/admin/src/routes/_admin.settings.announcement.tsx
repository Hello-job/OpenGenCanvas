import { createFileRoute } from '@tanstack/react-router'
import { AnnouncementPage } from '@/pages/admin/settings/announcement-page'

export const Route = createFileRoute('/_admin/settings/announcement')({
  component: AnnouncementPage,
})
