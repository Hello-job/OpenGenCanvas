import { ArrowUpRight } from 'lucide-react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import type { AgentFile } from '@opengencanvas/client/types/agent'

export function DocumentSourceLink({ source }: { source?: AgentFile['source'] }) {
  if (!source) return null
  return (
    <Tooltip
      content={`飞书 · 修订 ${source.revision} · ${new Date(source.readAt).toLocaleString()}`}
    >
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`查看飞书来源：${source.title}`}
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-soft hover:bg-contrast/5 focus-visible:outline-1 focus-visible:outline-soft"
      >
        <ArrowUpRight className="size-3.5" />
      </a>
    </Tooltip>
  )
}
