import { createFileRoute, redirect } from '@tanstack/react-router'
import { MarketingPage } from '@/pages/marketing/marketing-page'
import marketingStyles from '@/styles/marketing.css?url'
import { getMarketingHome } from '@/services/api/marketing'
import { marketingHead } from '@/lib/marketing/seo'

export const Route = createFileRoute('/')({
  beforeLoad: ({ location }) => {
    // Older workspace bookmarks used /?scopeId=… before the workbench had its own route.
    const scopeId = new URLSearchParams(location.searchStr).get('scopeId')
    if (scopeId) {
      throw redirect({ to: '/workbench', search: { scopeId }, replace: true, statusCode: 301 })
    }
  },
  loader: () => getMarketingHome(),
  head: ({ loaderData }) => {
    const head = marketingHead(loaderData?.site ?? { origin: null })
    return { ...head, links: [{ rel: 'stylesheet', href: marketingStyles }, ...head.links] }
  },
  component: Page,
})

function Page() {
  const { announcement, signedIn } = Route.useLoaderData()
  return <MarketingPage announcement={announcement} signedIn={signedIn} />
}
