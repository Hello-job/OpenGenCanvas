import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useId, useState } from 'react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { CanvasNodeIcon, CanvasReadIcon } from '@/components/icons/canvas-node-icon'
import { canvasReadSummary } from '@/pages/agent/utils/canvas-read-summary'
import {
  operationFailed,
  operationPending,
  operationSummary,
} from '@/pages/agent/utils/operation-presentation'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { RunTimelineEntry } from '@/pages/agent/utils/feed'
import type { NodeKind } from '@/pages/canvas/editor/document'

const labels = {
  image: '图片',
  text: '文本',
  video: '视频',
  audio: '音频',
  group: '分组',
  director: '3D 导演台',
  script: '脚本',
  storyboard: '分镜',
} satisfies Record<NodeKind, string>

export function CanvasReadActivity({ item, live }: { item: RunTimelineEntry; live: boolean }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const summary = canvasReadSummary(item.step, item.canvasReadSteps)
  const latest = item.canvasReadSteps?.at(-1) ?? item.step
  const working = (item.streaming ?? live) && operationPending({ ...item, step: latest })
  const failed = operationFailed(item)
  const expandable = !!summary && summary.count > 0
  const groups = Object.entries(labels).map(([kind, label]) => ({
    kind,
    label,
    count: summary?.counts.get(kind) ?? 0,
  }))
  const other = [...(summary?.counts ?? [])].reduce(
    (count, [kind, value]) => count + (Object.hasOwn(labels, kind) ? 0 : value),
    0,
  )
  if (other) groups.push({ kind: 'unknown', label: '其他', count: other })
  const text = summary
    ? `${summary.count} / ${summary.total} 个节点`
    : working
      ? ''
      : operationSummary(item)
  const heading = (
    <>
      <CanvasReadIcon
        aria-hidden="true"
        className="size-3.5 shrink-0 text-primary group-hover/disclosure:brightness-125"
      />
      <span className="shrink-0 font-normal">读取画布</span>
      {working && <Spinner aria-hidden="true" className="shrink-0 text-soft" />}
      {working && <span className="sr-only">读取中</span>}
      {text && (
        <span
          className={cn(
            'min-w-0 wrap-anywhere tabular-nums',
            failed
              ? 'text-error'
              : 'group-hover/disclosure:text-foreground group-focus-visible/disclosure:text-foreground',
          )}
        >
          {text}
        </span>
      )}
    </>
  )
  const headerClass =
    '-ml-1.5 flex min-h-8 w-fit max-w-full items-center gap-2 px-1.5 py-1 text-sm text-soft'
  return (
    <div data-slot="canvas-read-activity" className="min-w-0 py-1" aria-busy={working}>
      {expandable ? (
        <AgentDisclosureTrigger
          open={open}
          className={headerClass}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {heading}
        </AgentDisclosureTrigger>
      ) : (
        <div className={headerClass}>{heading}</div>
      )}
      {expandable && (
        <AgentDisclosure id={id} open={open}>
          {open && (
            <div className="pt-2 pb-1 pl-5 text-sm text-soft">
              <ul
                aria-label={
                  item.canvasReadSteps
                    ? '累计读取的节点分类'
                    : summary.partial
                      ? '本次读取的节点分类'
                      : '节点分类'
                }
                className="flex flex-wrap gap-x-5 gap-y-2"
              >
                {groups
                  .filter((group) => group.count > 0)
                  .map((group) => (
                    <li key={group.kind} className="flex items-center gap-1.5 whitespace-nowrap">
                      <CanvasNodeIcon
                        kind={group.kind}
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                      />
                      <span>{group.label}</span>
                      <span className="tabular-nums">{group.count}</span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </AgentDisclosure>
      )}
    </div>
  )
}
