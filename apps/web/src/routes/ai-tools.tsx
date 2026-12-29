import {
  catalogSearch,
  shortcutResourceId,
  findImageShortcut,
  type ImageShortcut,
} from '@opengencanvas/client/lib/tool-catalog'
import { findUtility, type CatalogUtility } from '@/pages/tools/catalog/catalog-entries'
import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { ToolCatalogPage } from '@/pages/tools/catalog/tool-catalog-page'

export const Route = createFileRoute('/ai-tools')({
  validateSearch: (
    s: Record<string, unknown>,
  ): ReturnType<typeof catalogSearch> & {
    tool?: ImageShortcut['id']
    utility?: CatalogUtility
    job?: string
    mixed?: true
    result?: string
    node?: string
  } => ({
    ...catalogSearch(s),
    job: s.tool === 'studio' || s.tool === 'reverse' ? shortcutResourceId(s.job) : undefined,
    mixed: s.tool === 'studio' && s.mixed === true ? true : undefined,
    result: shortcutResourceId(s.result),
    node: shortcutResourceId(s.node),
    utility: findUtility(s.utility),
    tool: findUtility(s.utility) ? undefined : findImageShortcut(s.tool)?.id,
  }),
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  component: Page,
})

function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId, category, tool, utility, mixed, job, result, node } = Route.useSearch()
  return (
    <ToolCatalogPage
      key={scopeId ?? `personal:${user.id}`}
      user={user}
      scopeId={scopeId}
      category={category}
      utility={utility}
      job={job}
      mixed={mixed}
      shortcut={findImageShortcut(tool)}
      result={result && node ? { canvasId: result, nodeId: node } : undefined}
    />
  )
}
