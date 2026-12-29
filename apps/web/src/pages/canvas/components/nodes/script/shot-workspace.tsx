import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useEffect, useState } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import { ScriptShots } from './shots'
import { changeScript, composeScript } from '@/pages/canvas/editor/script/document'
import { ScriptVersionList } from './media-versions'
import {
  ScriptPromptDraftContext,
  useScriptPromptDrafts,
} from '@/pages/canvas/hooks/use-script-prompt-drafts'
import type { ScriptShot } from '@/types/script'

export default function ScriptShotWorkspace({
  controller: c,
  shotId,
  onChangeShot,
  onClose,
}: {
  controller: ScriptNodeController
  shotId: string
  onChangeShot: (id: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState('shot')
  const [versionBusy, setVersionBusy] = useState(false)
  const [closing, setClosing] = useState(false)
  const closeLocked = c.busy || c.ai.busy || c.promptBatch.running || versionBusy || closing
  const promptDrafts = useScriptPromptDrafts()
  const confirmAction = useAppConfirmation()
  const index = c.doc.shots.findIndex((s) => s.id === shotId),
    shot = c.doc.shots[index]
  const [error, setError] = useState('')
  const [undo, setUndo] = useState<{
    shotId: string
    before: ScriptShot
    after: string
    expires: number
  } | null>(null)
  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(null), Math.max(0, undo.expires - Date.now()))
    return () => clearTimeout(timer)
  }, [undo])
  if (!shot) return null
  const flush = () => {
    if (promptDrafts.flush()) return true
    setError('请先处理未保存的提示词')
    return false
  }
  const close = async () => {
    if (closeLocked || !flush()) return
    if (!c.writable) {
      onClose()
      return
    }
    setClosing(true)
    try {
      await c.save()
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，草稿已保留')
      c.fail(cause)
    } finally {
      setClosing(false)
    }
  }
  const latest = () => {
    const node = c.editor.read().nodes.find((node) => node.id === c.node.id)
    if (!node?.data.script) throw new Error('脚本已删除')
    const row = node.data.script.shots.find((item) => item.id === shot.id)
    if (!row) throw new Error('镜头已删除')
    return { node, doc: node.data.script, row }
  }
  const fingerprint = () => {
    const { doc, row } = latest()
    return JSON.stringify([row, doc.brief, doc.style, doc.assets])
  }
  const compose = async (mode: 'local' | 'smart') => {
    try {
      if (c.locked || closing || !flush()) return
      const { row: original } = latest()
      if (original.imagePrompt || original.videoPrompt) {
        const before = fingerprint()
        if (
          !(await confirmAction({
            title: '覆盖当前双轨提示词？',
            confirmLabel: '确认合成',
            destructive: true,
          }))
        )
          return
        if (!flush()) return
        if (before !== fingerprint()) throw new Error('镜头已更新，请重新确认覆盖')
      }
      const { node, doc, row } = latest()
      if (mode === 'smart') {
        void c.ai.submit(false, 'prompts', [shot.id], c.textModel || undefined)
        return
      }
      const next = composeScript(doc, c.editor.read().nodes, node.data.scriptAssets, {
        shotIds: [shot.id],
        allowMissingAssets: true,
      })
      if (!c.update(next)) return
      setUndo({
        shotId: row.id,
        before: row,
        after: JSON.stringify([
          next.shots.find((item) => item.id === row.id),
          next.brief,
          next.style,
          next.assets,
        ]),
        expires: Date.now() + 20000,
      })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '合成失败')
    }
  }
  const undoCompose = () => {
    try {
      if (!undo || c.locked || !flush()) return
      if (undo.shotId !== shot.id || Date.now() > undo.expires || undo.after !== fingerprint())
        throw new Error('镜头已更新或撤销已过期，保留当前内容')
      const { doc } = latest()
      if (
        c.update(
          changeScript(
            doc,
            { ...doc, shots: doc.shots.map((item) => (item.id === shot.id ? undo.before : item)) },
            false,
          ),
        )
      ) {
        setUndo(null)
        setError('')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法撤销')
    }
  }
  return (
    <ScriptPromptDraftContext.Provider value={promptDrafts}>
      <Dialog.Root
        open
        onOpenChange={(open) => {
          if (!open) void close()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[150] bg-black/70" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed top-1/2 left-1/2 z-[151] flex h-[min(760px,calc(100dvh-32px))] w-[min(1160px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm"
            data-canvas-controls
            onKeyDown={(e) => {
              if (e.key !== 'Escape') e.stopPropagation()
            }}
          >
            <header className="mb-3 flex items-center gap-2">
              <Dialog.Title className="mr-auto font-medium">镜头 {index + 1}</Dialog.Title>
              <IconButton
                aria-label="上一镜头"
                disabled={index === 0 || closeLocked}
                onClick={() => {
                  if (flush()) onChangeShot(c.doc.shots[index - 1].id)
                }}
              >
                <ChevronLeft />
              </IconButton>
              <IconButton
                aria-label="下一镜头"
                disabled={index === c.doc.shots.length - 1 || closeLocked}
                onClick={() => {
                  if (flush()) onChangeShot(c.doc.shots[index + 1].id)
                }}
              >
                <ChevronRight />
              </IconButton>
              <IconButton aria-label="关闭镜头" disabled={closeLocked} onClick={() => void close()}>
                <X />
              </IconButton>
            </header>
            <Tabs
              value={tab}
              onValueChange={(value) => {
                if (!closeLocked && flush()) setTab(value)
              }}
              variant="underline"
              className="flex min-h-0 flex-1 flex-col"
            >
              <TabsList>
                <TabsTrigger value="shot">镜头与提示词</TabsTrigger>
                <TabsTrigger value="image">图片版本</TabsTrigger>
                <TabsTrigger value="video">视频版本</TabsTrigger>
              </TabsList>
              <TabsContent value="shot" className="mt-3 flex min-h-0 flex-1 flex-col">
                <fieldset
                  disabled={c.locked || closing}
                  className="flex min-h-0 min-w-0 flex-1 flex-col"
                >
                  <ScriptShots
                    sourceId={c.node.id}
                    disabled={c.locked || closing}
                    doc={{ ...c.doc, shots: [shot] }}
                    composedView
                    allowStructure={false}
                    shotNumbers={{ [shot.id]: index + 1 }}
                    getDocument={() =>
                      c.editor.read().nodes.find((node) => node.id === c.node.id)?.data.script
                    }
                    onChange={c.update}
                  />
                </fieldset>
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={c.locked || closing}
                    onClick={() => void compose('local')}
                  >
                    本地合成
                  </Button>
                  <Button
                    size="sm"
                    disabled={c.locked || closing || !!c.doc.draft || !c.ai.catalog.data?.available}
                    onClick={() => void compose('smart')}
                  >
                    智能合成
                  </Button>
                  {undo?.shotId === shot.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={c.locked || closing}
                      onClick={undoCompose}
                    >
                      撤销合成
                    </Button>
                  )}
                </div>
              </TabsContent>
              {(['image', 'video'] as const).map((kind) => (
                <TabsContent key={kind} value={kind} className="mt-3 min-h-0 flex-1 overflow-auto">
                  <ScriptVersionList
                    c={closing ? { ...c, locked: true } : c}
                    shotId={shot.id}
                    kind={kind}
                    onClose={onClose}
                    onBusyChange={setVersionBusy}
                  />
                </TabsContent>
              ))}
            </Tabs>
            {(error || c.error) && <Alert className="py-2">{error || c.error}</Alert>}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </ScriptPromptDraftContext.Provider>
  )
}
