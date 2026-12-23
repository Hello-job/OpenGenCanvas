import { createFileRoute, redirect } from '@tanstack/react-router'
import { currentUser } from '@/lib/auth'
import { ConnectionConsentPage } from '@/pages/connections/consent-page'

export const Route = createFileRoute('/connect/authorize')({
  validateSearch: (search: Record<string, unknown>): { request: string } => ({
    request:
      typeof search.request === 'string' && /^[A-Za-z0-9_-]{43}$/.test(search.request)
        ? search.request
        : '',
  }),
  beforeLoad: async ({ search }) => {
    const user = await currentUser()
    if (!user)
      throw redirect({
        to: '/login',
        search: { returnTo: `/connect/authorize?request=${search.request}` },
      })
    return { user }
  },
  component: Page,
})

function Page() {
  const { request } = Route.useSearch()
  return <ConnectionConsentPage requestId={request} />
}
