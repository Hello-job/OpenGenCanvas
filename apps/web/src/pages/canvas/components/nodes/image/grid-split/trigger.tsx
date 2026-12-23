import { NineGridIcon } from '../tool-icons'
import { GridMenu } from '@/pages/canvas/components/groups/grid/grid-menu'
import { useToolWorkspace } from '@/pages/canvas/components/tools/workspace-context'

export function GridSplitTrigger({ nodeId }: { nodeId: string }) {
  const open = useToolWorkspace()
  return (
    <GridMenu
      label="宫格切分"
      Icon={NineGridIcon}
      onSelect={(rows, columns) => open('image.grid-split', nodeId, { grid: { rows, columns } })}
    />
  )
}
