import { createFileRoute } from '@tanstack/react-router'
import { StorageSettingsPage } from '@/pages/admin/settings/storage-settings-page'

export const Route = createFileRoute('/_admin/settings/storage')({
  component: StorageSettingsPage,
})
