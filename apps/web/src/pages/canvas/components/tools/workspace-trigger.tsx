import { useContext } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  ActiveToolWorkspaceContext,
  useToolWorkspace,
  type ToolWorkspaceDefinition,
} from './workspace-context'

export function ToolWorkspaceTrigger({
  tool,
  nodeId,
}: {
  tool: ToolWorkspaceDefinition
  nodeId: string
}) {
  const open = useToolWorkspace()
  const active = useContext(ActiveToolWorkspaceContext)
  const selected = active?.id === tool.id && active.nodeId === nodeId
  if (tool.Trigger) return <tool.Trigger nodeId={nodeId} />
  const Icon = tool.Icon
  return Icon ? (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        'h-8 shrink-0 gap-1.5 px-2 text-sm text-foreground',
        selected && 'bg-contrast/10 text-contrast',
      )}
      aria-pressed={selected}
      disabled={active?.busy}
      aria-label={tool.label}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
      onPointerCancel={(event) => event.stopPropagation()}
      onClick={() => open(tool.id, nodeId)}
    >
      <Icon className="size-3.5" />
      {tool.label}
    </Button>
  ) : null
}
