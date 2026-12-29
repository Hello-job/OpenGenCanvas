import { useEffect, useRef, useState } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { ArrowLeft, Download, Film, Plus, X, MoreHorizontal, Copy, Trash2 } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import {
  ScriptPromptDraftContext,
  useScriptPromptDrafts,
} from '@/pages/canvas/hooks/use-script-prompt-drafts'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import type { ScriptShot } from '@/types/script'
import { ScriptTableOptions } from './script-table-options'
import { CanvasScriptTable } from './canvas-table'
import { ScriptAssets } from './assets'
import { ScriptShots } from './shots'
import { scriptRowColors } from '@/constants/canvas/script'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ScriptPromptBatchControl } from './prompt-batch-control'
import { ScriptAssetBatch } from './asset-batch'
import { ScriptTaskStatus } from './generation-panel'
import {
  changeScript,
  composeScript,
  createScriptShot,
} from '@/pages/canvas/editor/script/document'
import { scriptAssetEditFingerprint } from '@/pages/canvas/editor/script/asset-edits'

export default function ScriptWorkspace({
  controller: c,
  onShot,
}: {
  controller: ScriptNodeController
  onShot: (id: string) => void
}) {
  const promptDrafts = useScriptPromptDrafts()
  const confirmAction = useAppConfirmation()
  const [batch, setBatch] = useState(false)
  const [undo, setUndo] = useState<{
    before: ScriptShot[]
    after: ScriptShot[]
    expires: number
  } | null>(null)
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)
  const closeLocked = c.busy || c.ai.busy || c.promptBatch.running || closing
  const history = useRef(Symbol('script-workspace'))
  useEffect(() => () => c.editor.commands.endHistory(history.current), [c.editor])
  useEffect(() => {
    if (!undo) return
    const timeout = setTimeout(() => setUndo(null), Math.max(0, undo.expires - Date.now()))
    return () => clearTimeout(timeout)
  }, [undo])
  const close = async () => {
    if (closeLocked) return
    if (!promptDrafts.flush()) {
      setError('请先处理未保存的编辑')
      return
    }
    setClosing(true)
    try {
      if (c.writable) await c.save()
      c.setWorkspace(null)
    } catch (e) {
      c.fail(e)
    } finally {
      setClosing(false)
    }
  }
  const setWorkspace = (value: Parameters<typeof c.setWorkspace>[0]) => {
    if (!promptDrafts.flush()) {
      setError('请先处理未保存的编辑')
      return false
    }
    c.setWorkspace(value)
    setError('')
    return true
  }
  const selected = c.shotIds.filter((id) => c.visibleShots.some((s) => s.id === id))
  const compose = async () => {
    if (!promptDrafts.flush()) {
      setError('请先处理未保存的编辑')
      return
    }
    try {
      const readScript = () =>
        c.editor.read().nodes.find((node) => node.id === c.node.id)?.data.script
      const current = readScript()
      if (!current) throw new Error('脚本已删除')
      if (
        current.shots.some(
          (shot) => selected.includes(shot.id) && (shot.imagePrompt || shot.videoPrompt),
        )
      ) {
        const fingerprint = scriptAssetEditFingerprint(current)
        if (
          !(await confirmAction({
            title: '覆盖选中镜头的双轨提示词？',
            confirmLabel: '确认合成',
            destructive: true,
          }))
        )
          return
        const latest = readScript()
        if (!latest || scriptAssetEditFingerprint(latest) !== fingerprint)
          throw new Error('脚本已更新，请重新确认覆盖')
      }
      const before = current.shots.filter((s) => selected.includes(s.id)),
        next = composeScript(current, c.nodes, c.node.data.scriptAssets, {
          shotIds: selected,
          allowMissingAssets: true,
        })
      if (c.update(next)) {
        setUndo({
          before: structuredClone(before),
          after: structuredClone(next.shots.filter((s) => selected.includes(s.id))),
          expires: Date.now() + 20000,
        })
        setError('')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '合成失败')
    }
  }
  const undoCompose = () => {
    if (!undo || Date.now() > undo.expires) return
    const fields = (s: ScriptShot) =>
      JSON.stringify([
        s.imagePrompt,
        s.videoPrompt,
        s.composed,
        s.imagePromptState,
        s.videoPromptState,
      ])
    const current = c.editor.read().nodes.find((n) => n.id === c.node.id)?.data.script
    if (!current) return
    const shots = current.shots.map((shot) => {
      const after = undo.after.find((s) => s.id === shot.id),
        before = undo.before.find((s) => s.id === shot.id)
      return after && before && fields(shot) === fields(after)
        ? {
            ...shot,
            imagePrompt: before.imagePrompt,
            videoPrompt: before.videoPrompt,
            composed: before.composed,
            imagePromptState: before.imagePromptState,
            videoPromptState: before.videoPromptState,
          }
        : shot
    })
    c.update(changeScript(current, { ...current, shots }, false))
    setUndo(null)
  }
  const move = (id: string, offset: number) => {
    const index = c.doc.shots.findIndex((s) => s.id === id),
      next = index + offset
    if (index < 0 || next < 0 || next >= c.doc.shots.length) return
    const shots = [...c.doc.shots]
    ;[shots[index], shots[next]] = [shots[next], shots[index]]
    c.update(changeScript(c.doc, { ...c.doc, shots }, false))
  }
  return (
    <ScriptPromptDraftContext.Provider value={promptDrafts}>
      <Dialog.Root open onOpenChange={(open) => !open && void close()}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[130] bg-black/80" />
          <Dialog.Content
            aria-describedby={undefined}
            data-canvas-controls
            className="fixed inset-0 z-[131] flex size-full min-w-0 flex-col bg-panel text-sm outline-none"
            onKeyDown={(e) => {
              if (e.key !== 'Escape') e.stopPropagation()
            }}
            onEscapeKeyDown={(e) => {
              e.preventDefault()
              void close()
            }}
          >
            <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-line px-3 py-2 sm:px-6">
              <Dialog.Title className="mr-auto truncate font-medium">{c.node.name}</Dialog.Title>
              {c.workspace !== 'shots' && (
                <Button size="sm" variant="ghost" onClick={() => setWorkspace('shots')}>
                  <ArrowLeft className="size-3.5" />
                  脚本
                </Button>
              )}
              <span role="status" className="text-muted-foreground">
                {c.persistence?.status.mode === 'saved'
                  ? '已保存'
                  : c.persistence?.status.message || '待保存'}
              </span>
              {c.workspace === 'shots' && (
                <Select
                  value={c.view}
                  disabled={!c.writable}
                  onValueChange={(value) => c.setView(value as 'script' | 'creative')}
                >
                  <SelectTrigger aria-label="脚本视图" className="h-8 border-0 bg-transparent">
                    {c.view === 'script' ? '脚本视图' : '创意视图'}
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="script">脚本视图</SelectItem>
                    <SelectItem value="creative">创意视图</SelectItem>
                  </SelectContent>
                </Select>
              )}
              <IconButton aria-label="下载脚本 CSV" onClick={c.download}>
                <Download />
              </IconButton>
              <IconButton aria-label="关闭脚本" disabled={closeLocked} onClick={() => void close()}>
                <X />
              </IconButton>
            </header>
            {(c.error || c.notice || error || !c.writable) && (
              <p
                role={c.error || error || !c.writable ? 'alert' : 'status'}
                className="border-b border-line px-4 py-2 text-muted-foreground"
              >
                {c.error || error || (!c.writable ? '当前只读' : c.notice)}
              </p>
            )}
            {c.needsSave && (
              <div className="flex gap-2 border-b border-line px-4 py-2">
                <Button size="sm" onClick={() => void c.save().catch(c.fail)}>
                  重试保存
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setWorkspace(null)}>
                  保留草稿并关闭
                </Button>
              </div>
            )}
            {c.doc.draft && (
              <div className="border-b border-line px-4 py-2">
                <ScriptTaskStatus controller={c} />
              </div>
            )}
            {c.workspace === 'shots' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 px-3 py-2 sm:px-6">
                  <ScriptTableOptions
                    value={c.tableView}
                    onChange={c.setTableView}
                    disabled={c.locked}
                  />
                  <div className="ml-auto flex flex-wrap gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setWorkspace('assets')}>
                      资产
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        c.setShotIds(
                          c.visibleShots
                            .filter((s) => !s.imagePrompt.trim() || !s.videoPrompt.trim())
                            .map((s) => s.id),
                        )
                        setWorkspace('prompts')
                      }}
                    >
                      提示词
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={c.locked || !c.visibleShots.length}
                      onClick={() => {
                        if (setWorkspace(null)) c.openPanel('image')
                      }}
                    >
                      <Film className="size-3.5" />
                      生成分镜
                    </Button>
                  </div>
                </div>
                <div className="min-h-0 min-w-0 flex-1 px-3 sm:px-6">
                  <CanvasScriptTable
                    getDocument={() =>
                      c.editor.read().nodes.find((node) => node.id === c.node.id)?.data.script
                    }
                    doc={c.doc}
                    rows={c.visibleShots}
                    hiddenColumns={c.tableView.hiddenColumns}
                    nodes={c.nodes}
                    media={c.node.data.scriptAssets}
                    sourceId={c.node.id}
                    view={c.view}
                    disabled={c.locked}
                    onChange={c.update}
                    onShot={onShot}
                    onAsset={() => c.setWorkspace('assets')}
                  />
                </div>
                <div className="flex max-h-32 shrink-0 flex-wrap items-center gap-1 overflow-auto border-t border-line px-3 py-2 sm:px-6">
                  {c.visibleShots.map((shot, i) => (
                    <div
                      key={shot.id}
                      className="flex items-center gap-1"
                      draggable={!c.locked}
                      onDragStart={(e) =>
                        e.dataTransfer.setData('application/x-script-shot', shot.id)
                      }
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault()
                        const id = e.dataTransfer.getData('application/x-script-shot'),
                          from = c.doc.shots.findIndex((s) => s.id === id),
                          to = c.doc.shots.findIndex((s) => s.id === shot.id)
                        if (from < 0 || to < 0 || from === to) return
                        const shots = [...c.doc.shots],
                          item = shots.splice(from, 1)[0]
                        shots.splice(to, 0, item)
                        c.update(changeScript(c.doc, { ...c.doc, shots }, false))
                      }}
                    >
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={c.locked}
                        onClick={() => onShot(shot.id)}
                      >
                        镜头 {c.doc.shots.indexOf(shot) + 1}
                      </Button>
                      <IconButton
                        aria-label={`上移镜头 ${i + 1}`}
                        disabled={c.locked || c.doc.shots.indexOf(shot) === 0}
                        onClick={() => move(shot.id, -1)}
                      >
                        <ArrowLeft className="rotate-90" />
                      </IconButton>
                      <Popover.Root>
                        <Popover.Trigger asChild>
                          <IconButton
                            aria-label={`镜头 ${c.doc.shots.indexOf(shot) + 1} 操作`}
                            disabled={c.locked}
                          >
                            <MoreHorizontal />
                          </IconButton>
                        </Popover.Trigger>
                        <Popover.Portal>
                          <Popover.Content
                            className="z-[1400] w-40 rounded-[var(--radius-dialog)] border border-border bg-popover p-2"
                            sideOffset={6}
                          >
                            <div
                              role="group"
                              aria-label={`镜头 ${c.doc.shots.indexOf(shot) + 1} 颜色`}
                              className="flex flex-wrap gap-1 border-b border-line p-1"
                            >
                              {[
                                { value: '', label: '清除颜色', swatch: 'bg-transparent' } as const,
                                ...scriptRowColors,
                              ].map((color) => (
                                <IconButton
                                  key={color.value}
                                  aria-label={color.label}
                                  disabled={c.locked}
                                  aria-pressed={
                                    (c.node.data.scriptView?.rowColors?.[shot.id] ?? '') ===
                                    color.value
                                  }
                                  onClick={() => {
                                    const source = c.editor
                                      .read()
                                      .nodes.find((node) => node.id === c.node.id)
                                    if (
                                      !source?.data.script?.shots.some(
                                        (item) => item.id === shot.id,
                                      )
                                    )
                                      return
                                    const view = source.data.scriptView ?? {
                                      mode: 'script' as const,
                                      hiddenColumns: [],
                                      filters: [],
                                    }
                                    const rowColors = { ...view.rowColors }
                                    if (color.value) rowColors[shot.id] = color.value
                                    else delete rowColors[shot.id]
                                    c.editor.commands.setScriptView(c.node.id, {
                                      ...view,
                                      rowColors,
                                    })
                                  }}
                                >
                                  <span
                                    className={cn(
                                      'size-3.5 rounded-full border border-contrast/20',
                                      color.swatch,
                                    )}
                                  />
                                </IconButton>
                              ))}
                            </div>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="w-full justify-start"
                              disabled={c.locked || c.doc.shots.length >= 100}
                              onClick={() => {
                                const shots = [...c.doc.shots]
                                shots.splice(shots.indexOf(shot) + 1, 0, {
                                  ...structuredClone(shot),
                                  id: crypto.randomUUID(),
                                })
                                c.update(changeScript(c.doc, { ...c.doc, shots }, false))
                              }}
                            >
                              <Copy className="size-3.5" />
                              复制镜头
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="w-full justify-start"
                              disabled={c.locked || c.doc.shots.length === 1}
                              onClick={() =>
                                c.update(
                                  changeScript(
                                    c.doc,
                                    {
                                      ...c.doc,
                                      shots: c.doc.shots.filter((s) => s.id !== shot.id),
                                    },
                                    false,
                                  ),
                                )
                              }
                            >
                              <Trash2 className="size-3.5" />
                              删除镜头
                            </Button>
                          </Popover.Content>
                        </Popover.Portal>
                      </Popover.Root>
                      <IconButton
                        aria-label={`下移镜头 ${i + 1}`}
                        disabled={c.locked || c.doc.shots.indexOf(shot) === c.doc.shots.length - 1}
                        onClick={() => move(shot.id, 1)}
                      >
                        <ArrowLeft className="-rotate-90" />
                      </IconButton>
                    </div>
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={c.locked || c.doc.shots.length >= 100}
                    onClick={() => {
                      c.update(
                        changeScript(
                          c.doc,
                          { ...c.doc, shots: [...c.doc.shots, createScriptShot()] },
                          false,
                        ),
                      )
                    }}
                  >
                    <Plus className="size-3.5" />
                    添加镜头
                  </Button>
                </div>
              </>
            ) : c.workspace === 'assets' ? (
              <div className="flex min-h-0 flex-1 flex-col px-3 pb-3 sm:px-6">
                <div className="flex flex-wrap items-center gap-2 py-3">
                  <span className="mr-auto font-medium">角色、场景与道具</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={c.locked || !!c.doc.draft || !c.ai.catalog.data?.available}
                    onClick={() => void c.ai.submit(false, 'assets', [], c.textModel || undefined)}
                  >
                    从镜头提取资产
                  </Button>
                  <Button
                    size="sm"
                    disabled={c.locked || !c.doc.assets.length}
                    onClick={() => {
                      c.setAssetIds(c.doc.assets.filter((a) => !a.assetId).map((a) => a.id))
                      setBatch(true)
                    }}
                  >
                    批量生成资产
                  </Button>
                </div>
                <fieldset disabled={c.locked} className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <ScriptAssets
                    nodeId={c.node.id}
                    doc={c.doc}
                    nodes={c.nodes}
                    media={c.node.data.scriptAssets}
                    onChange={c.update}
                  />
                </fieldset>
                <Button
                  size="sm"
                  className="mt-3 self-end"
                  onClick={() => {
                    c.setShotIds(
                      c.visibleShots
                        .filter((s) => !s.imagePrompt.trim() || !s.videoPrompt.trim())
                        .map((s) => s.id),
                    )
                    setWorkspace('prompts')
                  }}
                >
                  合成提示词
                </Button>
              </div>
            ) : (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col px-3 pb-3 sm:px-6">
                <div className="flex flex-wrap items-center gap-2 py-3">
                  <Checkbox
                    label="全部镜头"
                    checked={!!selected.length && selected.length === c.visibleShots.length}
                    indeterminate={!!selected.length && selected.length < c.visibleShots.length}
                    onCheckedChange={(checked) =>
                      c.setShotIds(checked ? c.visibleShots.map((s) => s.id) : [])
                    }
                    disabled={c.locked}
                    className="min-h-8"
                  />
                  <span className="mr-auto text-muted-foreground">已选 {selected.length}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={c.locked || !selected.length}
                    onClick={() => void compose()}
                  >
                    本地合成
                  </Button>
                  <ScriptPromptBatchControl
                    controller={c}
                    shotIds={selected}
                    beforeStart={() => {
                      if (promptDrafts.flush()) return true
                      setError('请先处理未保存的编辑')
                      return false
                    }}
                  />
                  {undo && (
                    <Button size="sm" variant="ghost" onClick={undoCompose}>
                      撤销合成
                    </Button>
                  )}
                </div>
                <div className="mb-2 flex max-h-24 shrink-0 flex-wrap gap-x-4 overflow-auto">
                  {c.visibleShots.map((shot) => (
                    <Checkbox
                      key={shot.id}
                      label={`镜头 ${c.doc.shots.indexOf(shot) + 1}`}
                      checked={selected.includes(shot.id)}
                      onCheckedChange={(checked) =>
                        c.setShotIds(
                          checked
                            ? [...selected, shot.id]
                            : selected.filter((id) => id !== shot.id),
                        )
                      }
                      disabled={c.locked}
                      className="min-h-8"
                    />
                  ))}
                </div>
                <fieldset disabled={c.locked} className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <ScriptShots
                    doc={{ ...c.doc, shots: c.visibleShots }}
                    shotNumbers={Object.fromEntries(
                      c.doc.shots.map((shot, index) => [shot.id, index + 1]),
                    )}
                    getDocument={() =>
                      c.editor.read().nodes.find((node) => node.id === c.node.id)?.data.script
                    }
                    sourceId={c.node.id}
                    disabled={c.locked}
                    composedView
                    allowStructure={false}
                    onChange={(value) =>
                      c.update({
                        ...value,
                        shots: c.doc.shots.map(
                          (shot) => value.shots.find((next) => next.id === shot.id) ?? shot,
                        ),
                      })
                    }
                  />
                </fieldset>
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={c.locked || !selected.length}
                    onClick={() => {
                      if (setWorkspace(null)) c.setPanel('image')
                    }}
                  >
                    生成分镜
                  </Button>
                  <Button
                    size="sm"
                    disabled={c.locked || !selected.length}
                    onClick={() => {
                      if (setWorkspace(null)) c.setPanel('video')
                    }}
                  >
                    创建视频组
                  </Button>
                </div>
              </div>
            )}
            {batch && <ScriptAssetBatch controller={c} onClose={() => setBatch(false)} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </ScriptPromptDraftContext.Provider>
  )
}
