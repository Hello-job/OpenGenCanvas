import { Link, useSearch } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { CatalogGroup } from '@opengencanvas/client/lib/tool-catalog'

export function CatalogBackLink({
  scopeId,
  fallback,
}: {
  scopeId: string
  fallback: CatalogGroup
}) {
  const { category, reverse } = useSearch({ strict: false })
  const group = category ?? fallback
  return (
    <Link
      to="/ai-tools"
      search={
        reverse
          ? { scopeId, tool: 'reverse', job: reverse }
          : { scopeId, category: group === '全部' ? undefined : group }
      }
      aria-label={reverse ? '返回反推结果' : '返回 AI 工具'}
      className="grid size-9 place-items-center rounded-lg hover:bg-field"
    >
      <ArrowLeft className="size-3.5" />
    </Link>
  )
}
