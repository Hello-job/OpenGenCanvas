import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorCameraPathDrawOverlay() {
  const draft = useDirectorDeskSessionStore((state) => state.cameraPathDraft)
  const finish = useDirectorDeskSessionStore((state) => state.finishCameraPathDrawing)
  const cancel = useDirectorDeskSessionStore((state) => state.cancelCameraPathDrawing)
  if (!draft) return null

  return (
    <div className="pointer-events-none absolute inset-x-0 top-4 z-30 flex justify-center">
      <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-contrast/12 bg-black/75 px-3 py-2 text-sm text-white/75 shadow-panel backdrop-blur-xl">
        <span>
          {draft.mode === 'preset'
            ? `单击视口选择运镜中心点 · Alt + 滚轮调整高度（${draft.height.toFixed(1)}m）`
            : `单击布点 · 拖动调整视角 · 双击完成 · Alt + 滚轮调整高度（${draft.height.toFixed(1)}m）`}
        </span>
        <Button size="sm" variant="ghost" onClick={cancel}>
          取消
        </Button>
        {draft.mode === 'manual' ? (
          <Button size="sm" disabled={draft.points.length < 2} onClick={finish}>
            完成路径
          </Button>
        ) : null}
      </div>
    </div>
  )
}
