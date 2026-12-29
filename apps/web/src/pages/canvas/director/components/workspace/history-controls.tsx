import { Redo2, Undo2 } from 'lucide-react'
import { useEffect } from 'react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@opengencanvas/ui/components/ui/beui/tooltip'
import { isDirectorShortcutTarget } from '@/pages/canvas/director/utils/pilot-input'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorHistoryControls() {
  const canUndo = useDirectorDeskSessionStore(
    (s) =>
      s.editable &&
      !s.videoExporting &&
      !s.motionPlaying &&
      s.history.current === s.project &&
      s.history.past.length > 0,
  )
  const canRedo = useDirectorDeskSessionStore(
    (s) =>
      s.editable &&
      !s.videoExporting &&
      !s.motionPlaying &&
      s.history.current === s.project &&
      s.history.future.length > 0,
  )
  const undo = useDirectorDeskSessionStore((s) => s.undo)
  const redo = useDirectorDeskSessionStore((s) => s.redo)

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.key.toLowerCase() !== 'z' ||
        !isDirectorShortcutTarget(event)
      )
        return
      event.preventDefault()
      event.stopPropagation()
      if (event.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [redo, undo])

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="撤销"
            disabled={!canUndo}
            onClick={undo}
            className="size-8"
          >
            <Undo2 className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>撤销（⌘/Ctrl Z）</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="重做"
            disabled={!canRedo}
            onClick={redo}
            className="size-8"
          >
            <Redo2 className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>重做（⌘/Ctrl Shift Z）</TooltipContent>
      </Tooltip>
    </>
  )
}
