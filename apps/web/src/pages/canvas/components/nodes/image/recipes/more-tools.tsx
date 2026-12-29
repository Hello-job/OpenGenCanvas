import { ImagePresetIcon } from '../tool-icons'
import { ChevronDown, ScanFace } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu'
import {
  useToolWorkspace,
  type ToolWorkspaceDefinition,
} from '@/pages/canvas/components/tools/workspace-context'
import { SheetOptions, sheetMenuClass } from './sheet-options'

const menuClass = 'min-w-40 rounded-dialog p-1'
const row = 'h-8 gap-2 px-2.5 py-1'
export function MoreImageTools({
  nodeId,
  tools,
}: {
  nodeId: string
  tools: readonly ToolWorkspaceDefinition[]
}) {
  const open = useToolWorkspace()
  function item(id: string, label?: string) {
    const tool = tools.find((t) => t.id === 'image.' + id)
    if (!tool?.Icon) return null
    return (
      <DropdownMenuItem key={id} className={row} onSelect={() => open(tool.id, nodeId)}>
        <tool.Icon />
        {label ?? tool.label}
      </DropdownMenuItem>
    )
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label="更多"
          className="group h-8 shrink-0 gap-1 px-2 text-sm text-soft data-[state=open]:bg-surface-hover"
        >
          更多
          <ChevronDown className="size-3.5 group-data-[state=open]:rotate-180" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label="更多"
        align="start"
        sideOffset={4}
        className={menuClass}
        data-canvas-controls
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className={row}>
            <ScanFace />
            人像质感调节
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            data-canvas-controls
            aria-label="人像质感调节"
            className={menuClass}
          >
            {item('portrait', '人像调节')}
            {item('emotion')}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {item('expand')}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className={row}>
            <ImagePresetIcon />
            九宫格
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            data-canvas-controls
            aria-label="九宫格"
            className={sheetMenuClass}
            collisionPadding={8}
          >
            <SheetOptions onPick={(preset) => open('image.sheets', nodeId, { preset })} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {item('upscale')}
        {item('grade')}
        {item('makeup')}
        {item('vector')}
        {item('erase')}
        {item('cutout')}
        {item('reverse')}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
