import { createFileRoute } from '@tanstack/react-router'
import { modelWorkspaceSearch } from '@/pages/admin/model-management/utils/workspace'
import { ChannelsPage } from '@/pages/admin/model-management/channels-page'

export const Route = createFileRoute('/_admin/providers')({
  validateSearch: modelWorkspaceSearch,
  component: Page,
})
function Page() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <ChannelsPage
      search={search}
      update={(patch, replace) =>
        void navigate({ search: (previous) => ({ ...previous, ...patch }), replace })
      }
    />
  )
}
