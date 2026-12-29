import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useState } from 'react'
import { Pause, Play, Sparkles, X } from 'lucide-react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import { scriptAssetEditFingerprint } from '@/pages/canvas/editor/script/asset-edits'
import { scriptPromptBatchProgress } from '@/pages/canvas/editor/script/prompt-batch'

export function ScriptPromptBatchControl({
  controller: c,
  shotIds,
  beforeStart,
}: {
  controller: ScriptNodeController
  shotIds: string[]
  beforeStart?: () => boolean
}) {
  const batch = c.promptBatch,
    plan = batch.plan,
    progress = plan && scriptPromptBatchProgress(plan, c.doc),
    complete = progress?.allApplied ?? false,
    reviewNumbers =
      progress?.reviewShotIds.map((id) => {
        const index = c.doc.shots.findIndex((shot) => shot.id === id)
        return index < 0 ? '已删除镜头' : String(index + 1)
      }) ?? []
  const confirmAction = useAppConfirmation()
  const [error, setError] = useState('')
  const readNode = () => c.editor.read().nodes.find((n) => n.id === c.node.id)
  const start = async () => {
    setError('')
    if (beforeStart?.() === false) return
    const doc = readNode()?.data.script
    if (!doc) return
    const ids = [...shotIds]
    if (
      ids.some((id) => {
        const shot = doc.shots.find((s) => s.id === id)
        return shot && (shot.imagePrompt.trim() || shot.videoPrompt.trim())
      })
    ) {
      const fingerprint = scriptAssetEditFingerprint(doc)
      if (
        !(await confirmAction({
          title: '覆盖所选镜头的双轨提示词？',
          description: `${ids.length} 个镜头，分 ${Math.ceil(ids.length / 20)} 批处理。`,
          confirmLabel: '确认合成',
          destructive: true,
        }))
      )
        return
      if (beforeStart?.() === false) return
      const latest = readNode()?.data.script
      if (!latest || scriptAssetEditFingerprint(latest) !== fingerprint) {
        setError('脚本已更新，请重新确认覆盖')
        return
      }
    }
    await batch.start(ids, c.textModel || undefined)
  }
  const discard = async () => {
    if (
      !plan ||
      !(await confirmAction({
        title: '移除批次计划？',
        description: '已应用的提示词会保留。正在执行或结果未知的任务需要先核对。',
        confirmLabel: '移除计划',
        destructive: true,
      }))
    )
      return
    if (readNode()?.data.scriptView?.promptBatch?.id !== plan.id) {
      setError('批次计划已更新，请重新确认')
      return
    }
    await batch.discard()
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {(!plan || complete) && (
        <Button
          size="sm"
          variant="secondary"
          disabled={
            c.locked ||
            !shotIds.length ||
            !!c.doc.draft ||
            c.ai.catalog.isError ||
            !c.ai.catalog.data?.available
          }
          onClick={start}
        >
          <Sparkles className="size-3.5" />
          智能合成
        </Button>
      )}
      {plan && (
        <>
          <span role="status" className="text-muted-foreground">
            可用 {progress?.readyShots ?? 0}/{plan.shotIds.length} 镜头 · 已应用{' '}
            {progress?.appliedChunks ?? 0}/{plan.chunks.length} 批
          </span>
          {batch.running ? (
            <Button size="sm" variant="secondary" onClick={batch.pause}>
              <Pause className="size-3.5" />
              暂停后续批次
            </Button>
          ) : (
            <>
              {!complete && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!c.writable || c.ai.busy}
                  onClick={() => {
                    if (beforeStart?.() !== false) void batch.resume()
                  }}
                >
                  <Play className="size-3.5" />
                  继续批次
                </Button>
              )}
              <IconButton aria-label="移除提示词批次计划" disabled={!c.writable} onClick={discard}>
                <X />
              </IconButton>
            </>
          )}
        </>
      )}
      {!!reviewNumbers.length && (
        <p role="status" className="basis-full text-warning">
          待核对镜头：{reviewNumbers.join('、')}。重新选择后可单独合成。
        </p>
      )}
      {(error || batch.error) && <Alert className="basis-full">{error || batch.error}</Alert>}
      {!batch.running && plan && !complete && !batch.error && (
        <p className="basis-full text-muted-foreground">继续时核对原请求，再处理剩余镜头</p>
      )}
    </div>
  )
}
