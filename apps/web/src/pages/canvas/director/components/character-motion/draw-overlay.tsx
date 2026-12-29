import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorCharacterPathDrawOverlay() {
  const project = useDirectorDeskSessionStore((state) => state.project)
  const draft = useDirectorDeskSessionStore((state) => state.characterPathDraft)
  const finish = useDirectorDeskSessionStore((state) => state.finishCharacterPathDrawing)
  const cancel = useDirectorDeskSessionStore((state) => state.cancelCharacterPathDrawing)

  if (!draft) return null
  const character = project?.objects.find((object) => object.id === draft.characterId)

  return (
    <div className="pointer-events-none absolute inset-x-0 top-4 z-30 flex justify-center">
      <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-emerald-300/20 bg-black/75 px-3 py-2 text-sm text-white/75 shadow-panel backdrop-blur-xl">
        <span>
          正在绘制「{character?.name ?? '角色'}」的移动路径 · 单击布点 · 拖动调整视角 · 双击完成
        </span>
        <Button size="sm" variant="ghost" onClick={cancel}>
          取消
        </Button>
        <Button size="sm" disabled={draft.points.length < 2} onClick={finish}>
          完成路径
        </Button>
      </div>
    </div>
  )
}
