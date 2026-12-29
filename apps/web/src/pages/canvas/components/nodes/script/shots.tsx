import { scriptFieldClass } from '@/constants/canvas/script'
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Select } from '@opengencanvas/ui/components/ui/input'
import {
  createScriptShot,
  changeScript,
  scriptPromptState,
} from '@/pages/canvas/editor/script/document'
import { ScriptDialogueCell } from './dialogue-cell'
import { ScriptTextCell } from './text-cell'
import { ScriptPromptTrackEditor } from './prompt-track-editor'
import { ScriptAssetImageCell } from './asset-image-cell'
import type { ScriptDocument, ScriptShot } from '@/types/script'

const columns = [
  ['description', '画面描述', 4000],
  ['shotSize', '景别', 100],
  ['emotion', '情绪', 2000],
  ['lighting', '光影氛围', 2000],
  ['dialogue', '对白·旁白', 2000],
  ['sound', '音效', 2000],
  ['bgm', '背景音乐', 2000],
  ['sfx', '拟音', 2000],
  ['camera', '运镜', 2000],
] as const

export function ScriptShots({
  doc,
  composedView = false,
  allowStructure = true,
  shotNumbers,
  sourceId,
  disabled = false,
  getDocument,
  onChange,
}: {
  doc: ScriptDocument
  composedView?: boolean
  allowStructure?: boolean
  shotNumbers?: Record<string, number>
  sourceId?: string
  disabled?: boolean
  getDocument?: () => ScriptDocument | undefined
  onChange: (doc: ScriptDocument) => void | boolean
}) {
  const update = (shot: ScriptShot, patch: Partial<ScriptShot>, invalidate = true) => {
    const current = getDocument ? getDocument() : doc
    if (!current) return false
    const currentShot = current.shots.find((value) => value.id === shot.id)
    if (!currentShot) return false
    if (
      !invalidate &&
      (['imagePrompt', 'videoPrompt'] as const).some(
        (key) =>
          patch[key] !== undefined &&
          currentShot[key] !== shot[key] &&
          currentShot[key] !== patch[key],
      )
    )
      return false
    if (
      (Object.keys(patch) as (keyof ScriptShot)[]).some(
        (key) =>
          JSON.stringify(currentShot[key]) !== JSON.stringify(shot[key]) &&
          JSON.stringify(currentShot[key]) !== JSON.stringify(patch[key]),
      )
    )
      return false
    const next = { ...currentShot, ...patch }
    if (!invalidate) {
      if (patch.imagePrompt !== undefined)
        next.imagePromptState = patch.imagePrompt.trim() ? 'synced' : 'none'
      if (patch.videoPrompt !== undefined)
        next.videoPromptState = patch.videoPrompt.trim() ? 'synced' : 'none'
      next.composed =
        scriptPromptState(next, 'image') === 'synced' &&
        scriptPromptState(next, 'video') === 'synced'
    }
    return onChange(
      changeScript(
        current,
        { ...current, shots: current.shots.map((s) => (s.id === shot.id ? next : s)) },
        invalidate,
      ),
    )
  }
  const move = (index: number, offset: number) => {
    const shots = [...doc.shots]
    ;[shots[index], shots[index + offset]] = [shots[index + offset], shots[index]]
    onChange(changeScript(doc, { ...doc, shots }, false))
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-lg border border-line">
        <table className="w-full min-w-[1560px] table-fixed border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-surface-dim text-muted-foreground">
            <tr>
              <th className="w-20 p-3 font-normal">镜号</th>
              <th className="w-24 p-3 font-normal">时长</th>
              {columns.map(([key, label]) => (
                <th
                  key={key}
                  className={
                    key === 'description' ? 'w-72 p-3 font-normal' : 'w-40 p-3 font-normal'
                  }
                >
                  {label}
                </th>
              ))}
              {sourceId && <th className="w-40 p-3 font-normal">参考帧</th>}
              <th className="w-48 p-3 font-normal">参考资产</th>
              {composedView && (
                <>
                  <th className="w-80 p-3 font-normal">图片提示词</th>
                  <th className="w-80 p-3 font-normal">视频提示词</th>
                </>
              )}
              {allowStructure && <th className="w-40 p-3 font-normal">操作</th>}
            </tr>
          </thead>
          <tbody>
            {doc.shots.map((shot, index) => (
              <tr
                key={shot.id}
                className="border-t border-line align-top focus-within:bg-contrast/[0.02] hover:bg-contrast/[0.02]"
              >
                <td className="p-3 text-muted-foreground tabular-nums">
                  {shotNumbers?.[shot.id] ?? index + 1}
                </td>
                <td className="p-2">
                  <input
                    aria-label={`镜头 ${shotNumbers?.[shot.id] ?? index + 1} 时长（秒）`}
                    type="number"
                    min={1}
                    max={60}
                    step={0.1}
                    className={scriptFieldClass}
                    value={shot.duration}
                    onChange={(e) => {
                      const n = e.currentTarget.valueAsNumber
                      if (Number.isFinite(n) && n >= 1 && n <= 60) update(shot, { duration: n })
                    }}
                  />
                </td>
                {columns.map(([key, label, max]) => (
                  <td key={key} className="p-2">
                    {key === 'dialogue' ? (
                      <ScriptDialogueCell
                        shot={shot}
                        assets={doc.assets}
                        label={`镜头 ${shotNumbers?.[shot.id] ?? index + 1} 对白·旁白`}
                        disabled={disabled}
                        onCommit={(patch) => update(shot, patch)}
                      />
                    ) : key === 'description' ? (
                      <ScriptTextCell
                        label={`镜头 ${shotNumbers?.[shot.id] ?? index + 1} 画面描述`}
                        value={shot.description}
                        assets={doc.assets}
                        disabled={disabled}
                        maxLength={4000}
                        onCommit={(value) => update(shot, { description: value })}
                      />
                    ) : key === 'shotSize' ? (
                      <Select
                        aria-label={`镜头 ${shotNumbers?.[shot.id] ?? index + 1} 景别`}
                        className="h-8 w-full border-0 bg-transparent px-2 py-1 focus-visible:outline-none"
                        value={shot.shotSize}
                        onChange={(e) => update(shot, { shotSize: e.target.value })}
                      >
                        <option value="">选择景别</option>
                        {!['', '远景', '全景', '中景', '近景', '特写', '大特写'].includes(
                          shot.shotSize,
                        ) && <option>{shot.shotSize}</option>}
                        {['远景', '全景', '中景', '近景', '特写', '大特写'].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </Select>
                    ) : (
                      <textarea
                        aria-label={`镜头 ${shotNumbers?.[shot.id] ?? index + 1} ${label}`}
                        rows={4}
                        maxLength={max}
                        placeholder="填写"
                        className={scriptFieldClass}
                        value={shot[key] ?? ''}
                        onChange={(e) => update(shot, { [key]: e.target.value })}
                      />
                    )}
                  </td>
                ))}
                {sourceId && (
                  <td className="p-2">
                    <ScriptAssetImageCell
                      nodeId={sourceId}
                      shotId={shot.id}
                      disabled={disabled}
                      label={`镜头 ${shotNumbers?.[shot.id] ?? index + 1} 参考帧`}
                    />
                  </td>
                )}
                <td className="space-y-1 p-3">
                  {doc.assets.length ? (
                    doc.assets.map((a) => (
                      <label key={a.id} className="flex min-h-8 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-3.5 accent-[#ccc]"
                          checked={shot.assetIds.includes(a.id)}
                          disabled={!shot.assetIds.includes(a.id) && shot.assetIds.length >= 20}
                          onChange={(e) =>
                            update(shot, {
                              assetIds: e.target.checked
                                ? [...shot.assetIds, a.id]
                                : shot.assetIds.filter((id) => id !== a.id),
                            })
                          }
                        />
                        <span className="break-words">{a.name}</span>
                      </label>
                    ))
                  ) : (
                    <span className="text-muted-foreground">未添加</span>
                  )}
                </td>
                {composedView && (
                  <>
                    {(['imagePrompt', 'videoPrompt'] as const).map((key) => (
                      <td key={key} className="p-2">
                        <span className="px-2 text-muted-foreground">
                          {
                            {
                              none: '待合成',
                              synced: '已合成',
                              stale: '待更新',
                              generating: '合成中',
                            }[scriptPromptState(shot, key === 'imagePrompt' ? 'image' : 'video')]
                          }
                        </span>
                        <ScriptPromptTrackEditor
                          label={`镜头 ${shotNumbers?.[shot.id] ?? index + 1} ${key === 'imagePrompt' ? '图片' : '视频'}提示词`}
                          value={shot[key]}
                          disabled={disabled}
                          onCommit={(value) => update(shot, { [key]: value }, false)}
                        />
                      </td>
                    ))}
                  </>
                )}
                {allowStructure && (
                  <td className="p-2">
                    <div className="flex flex-wrap gap-1">
                      <IconButton
                        aria-label={`上移镜头 ${shotNumbers?.[shot.id] ?? index + 1}`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp />
                      </IconButton>
                      <IconButton
                        aria-label={`下移镜头 ${shotNumbers?.[shot.id] ?? index + 1}`}
                        disabled={index === doc.shots.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown />
                      </IconButton>
                      <IconButton
                        aria-label={`复制镜头 ${shotNumbers?.[shot.id] ?? index + 1}`}
                        disabled={doc.shots.length >= 100}
                        onClick={() => {
                          const shots = [...doc.shots]
                          shots.splice(index + 1, 0, {
                            ...structuredClone(shot),
                            id: crypto.randomUUID(),
                          })
                          onChange(changeScript(doc, { ...doc, shots }, false))
                        }}
                      >
                        <Copy />
                      </IconButton>
                      <IconButton
                        aria-label={`删除镜头 ${shotNumbers?.[shot.id] ?? index + 1}`}
                        disabled={doc.shots.length === 1}
                        onClick={() =>
                          onChange(
                            changeScript(
                              doc,
                              { ...doc, shots: doc.shots.filter((s) => s.id !== shot.id) },
                              false,
                            ),
                          )
                        }
                      >
                        <Trash2 />
                      </IconButton>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {allowStructure && (
        <Button
          size="sm"
          variant="ghost"
          className="mt-2 self-start"
          disabled={doc.shots.length >= 100}
          onClick={() =>
            onChange(
              changeScript(doc, { ...doc, shots: [...doc.shots, createScriptShot()] }, false),
            )
          }
        >
          <Plus className="size-3.5" /> 添加镜头
        </Button>
      )}
    </div>
  )
}
