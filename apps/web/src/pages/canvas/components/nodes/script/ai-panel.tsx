import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { agentRunActive, agentStatus } from '@/pages/agent'
import type { useScriptDraft } from '@/pages/canvas/hooks/use-script-draft'
import type { ScriptAIMode, ScriptDocument } from '@/types/script'

const names = { full: '编写脚本', assets: '提取资产', prompts: '智能合成' }
export function ScriptAIPanel({
  ai,
  doc,
  mode,
  shotIds,
  onShotIds,
}: {
  ai: ReturnType<typeof useScriptDraft>
  doc: ScriptDocument
  mode: ScriptAIMode
  shotIds: string[]
  onShotIds: (ids: string[]) => void
}) {
  const draft = doc.draft
  const activeMode = draft ? (draft.mode ?? 'full') : mode
  const run = ai.detail.data?.run
  const preview = ai.preview?.requestId === draft?.requestId ? ai.preview?.script : undefined
  const targets = draft?.shotIds ?? shotIds
  return (
    <div className="mb-4 max-h-72 shrink-0 space-y-3 overflow-auto border-y border-line py-3">
      {!draft ? (
        <>
          {mode === 'prompts' && (
            <div className="flex flex-wrap gap-x-4 gap-y-1" aria-label="智能合成目标镜头">
              {doc.shots.map((shot, index) => (
                <Checkbox
                  key={shot.id}
                  checked={shotIds.includes(shot.id)}
                  disabled={!shotIds.includes(shot.id) && shotIds.length >= 20}
                  onCheckedChange={(checked) =>
                    onShotIds(
                      checked ? [...shotIds, shot.id] : shotIds.filter((id) => id !== shot.id),
                    )
                  }
                  label={`镜头 ${index + 1}`}
                  className="min-h-8"
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-muted-foreground">
              {ai.catalog.isError
                ? '文本模型读取失败'
                : ai.catalog.isPending
                  ? '正在读取文本模型…'
                  : ai.catalog.data?.models[0]?.name || '未配置文本模型'}
            </span>
            {ai.catalog.isError && (
              <Button size="sm" variant="ghost" onClick={() => void ai.catalog.refetch()}>
                重试读取
              </Button>
            )}
            <Button
              size="sm"
              disabled={
                ai.catalog.isError ||
                !ai.catalog.data?.available ||
                (mode === 'full'
                  ? !doc.brief.trim()
                  : mode === 'prompts'
                    ? !shotIds.length
                    : !doc.shots.some((s) => s.description.trim()))
              }
              onClick={() => void ai.submit(false, mode, shotIds)}
            >
              {names[mode]}
              {mode === 'prompts' ? `（${shotIds.length}/20）` : ''}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span role="status">
              {names[activeMode]} ·{' '}
              {run ? agentStatus(run) : ai.detail.isFetching ? '查询任务中…' : '请求待核对'}
            </span>
            {!run && (
              <Button size="sm" variant="secondary" onClick={() => void ai.submit(true)}>
                恢复原请求
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void ai.detail.refetch()}>
              刷新状态
            </Button>
            {run?.status === 'succeeded' && (
              <Button size="sm" variant="secondary" onClick={() => void ai.loadPreview()}>
                预览结果
              </Button>
            )}
            {(run || ai.rejected) && (
              <Button size="sm" variant="ghost" onClick={() => void ai.requestClear()}>
                {run && agentRunActive(run) ? '停止任务' : '移除草稿'}
              </Button>
            )}
            {run && (
              <a
                className="min-h-8 px-2 py-1 underline underline-offset-4"
                target="_blank"
                rel="noreferrer"
                href={`/agent?session=${encodeURIComponent(run.sessionId)}`}
              >
                在 Agent 查看
              </a>
            )}
          </div>
          {ai.detail.error && <Alert>{ai.detail.error.message}</Alert>}
          {preview && (
            <div className="space-y-2">
              {activeMode === 'assets' ? (
                <>
                  <p>{preview.assets.length} 个资产</p>
                  <p className="text-muted-foreground">
                    {preview.assets.map((a) => a.name).join('、')}
                  </p>
                </>
              ) : activeMode === 'prompts' ? (
                <>
                  <p>
                    {preview.shots.filter((s) => targets.includes(s.id) && s.composed).length}/
                    {targets.length} 个镜头已合成
                  </p>
                  <ol className="list-inside list-decimal space-y-1 text-muted-foreground">
                    {preview.shots
                      .filter((s) => targets.includes(s.id))
                      .map((s) => (
                        <li key={s.id}>
                          {s.composed ? s.imagePrompt : '未返回完整双轨提示词，原内容已保留'}
                        </li>
                      ))}
                  </ol>
                </>
              ) : (
                <>
                  <p>
                    {preview.shots.length} 个镜头 · {preview.assets.length} 个资产
                  </p>
                  <ol className="list-inside list-decimal space-y-1 text-muted-foreground">
                    {preview.shots.map((s) => (
                      <li key={s.id}>{s.description}</li>
                    ))}
                  </ol>
                </>
              )}
              <Button
                size="sm"
                disabled={doc.revision !== draft.baseRevision}
                onClick={() => void ai.apply()}
              >
                {activeMode === 'full'
                  ? '应用草稿，替换镜头与资产'
                  : activeMode === 'assets'
                    ? '合并资产与引用'
                    : '应用目标镜头提示词'}
              </Button>
              {doc.revision !== draft.baseRevision && (
                <Alert>脚本已有新编辑，AI 草稿不能覆盖。</Alert>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
