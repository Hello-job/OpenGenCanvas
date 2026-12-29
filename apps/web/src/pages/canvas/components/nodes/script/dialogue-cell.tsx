import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Select } from '@opengencanvas/ui/components/ui/input'
import { scriptDialogueText } from '@/pages/canvas/editor/script/document'
import type { ScriptAsset, ScriptShot } from '@/types/script'
import { ScriptPromptDraftContext } from '@/pages/canvas/hooks/use-script-prompt-drafts'
import { scriptFieldClass } from '@/constants/canvas/script'

type Line = NonNullable<ScriptShot['dialogueLines']>[number]

export function ScriptDialogueCell({
  shot,
  assets,
  label,
  disabled = false,
  onCommit,
}: {
  shot: ScriptShot
  assets: ScriptAsset[]
  label: string
  disabled?: boolean
  onCommit: (patch: Pick<ScriptShot, 'dialogue' | 'dialogueLines'>) => void | boolean
}) {
  const composing = useRef(false)
  const registry = useContext(ScriptPromptDraftContext)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Line[]>([])
  const [started, setStarted] = useState('')
  const [error, setError] = useState('')
  const fingerprint = JSON.stringify([
    shot.dialogue,
    shot.dialogueLines,
    assets.map((a) => [a.id, a.name]),
  ])
  const begin = () => {
    if (disabled) return
    setDraft(
      shot.dialogueLines?.map((line) => ({ ...line })) ??
        (shot.dialogue ? [{ id: crypto.randomUUID(), kind: 'speech', text: shot.dialogue }] : []),
    )
    setStarted(fingerprint)
    setError('')
    setOpen(true)
  }
  const finish = () => {
    if (!open) return true
    if (composing.current) return false
    if (disabled) {
      setError('当前只读，草稿尚未提交')
      return false
    }
    if (fingerprint !== started) {
      setError('对白或角色已更新，取消后重新编辑')
      return false
    }
    const lines = draft.filter((line) => line.text.trim())
    const dialogue = lines.length
      ? scriptDialogueText({ ...shot, dialogueLines: lines }, assets)
      : ''
    if ([...dialogue].length > 2000) {
      setError('对白与旁白合计不能超过 2000 字')
      return false
    }
    if (
      JSON.stringify(shot.dialogueLines ?? []) !== JSON.stringify(lines) ||
      shot.dialogue !== dialogue
    ) {
      if (onCommit({ dialogueLines: lines, dialogue }) === false) {
        setError('未能保存对白，草稿已保留')
        return false
      }
    }
    setOpen(false)
    return true
  }
  useLayoutEffect(() => registry?.register(finish))
  const patch = (id: string, value: Partial<Line>) =>
    setDraft((lines) => lines.map((line) => (line.id === id ? { ...line, ...value } : line)))
  const move = (index: number, offset: number) => {
    const lines = [...draft]
    ;[lines[index], lines[index + offset]] = [lines[index + offset], lines[index]]
    setDraft(lines)
  }
  return (
    <Popover.Root open={open} onOpenChange={(value) => (value ? begin() : finish())}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-disabled={disabled}
          className="tiny-scrollbar max-h-28 min-h-24 w-full overflow-auto rounded-[var(--radius-control)] px-2 py-1 text-left text-sm leading-5 break-words whitespace-pre-wrap hover:bg-contrast/5 focus-visible:outline focus-visible:outline-contrast/30"
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {scriptDialogueText(shot, assets) || '—'}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          className="z-[1500] w-[min(560px,calc(100vw-24px))] rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm shadow-panel"
          aria-label={label}
          onEscapeKeyDown={(event) => {
            event.preventDefault()
            event.stopPropagation()
            if (composing.current) return
            setOpen(false)
          }}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span>{label}</span>
            <span className="text-muted-foreground">{draft.length}/50</span>
          </div>
          <div className="tiny-scrollbar max-h-[55vh] space-y-3 overflow-auto">
            {draft.map((line, index) => (
              <div key={line.id} className="space-y-1">
                <div className="flex flex-wrap items-center gap-1">
                  <Select
                    aria-label={`第 ${index + 1} 行类型`}
                    value={line.kind}
                    className="h-8 w-24"
                    onChange={(event) =>
                      patch(line.id, { kind: event.target.value as Line['kind'] })
                    }
                  >
                    <option value="speech">对白</option>
                    <option value="voiceover">旁白</option>
                  </Select>
                  <Select
                    aria-label={`第 ${index + 1} 行说话角色`}
                    value={line.characterRef ?? ''}
                    className="h-8 min-w-24 flex-1"
                    onChange={(event) =>
                      patch(line.id, { characterRef: event.target.value || undefined })
                    }
                  >
                    <option value="">未指定角色</option>
                    {assets
                      .filter((a) => a.kind === 'character')
                      .map((asset) => (
                        <option key={asset.id} value={asset.id}>
                          {asset.name}
                        </option>
                      ))}
                  </Select>
                  <IconButton
                    aria-label={`上移第 ${index + 1} 行`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp />
                  </IconButton>
                  <IconButton
                    aria-label={`下移第 ${index + 1} 行`}
                    disabled={index === draft.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown />
                  </IconButton>
                  <IconButton
                    aria-label={`删除第 ${index + 1} 行`}
                    onClick={() => setDraft(draft.filter((v) => v.id !== line.id))}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
                <textarea
                  aria-label={`第 ${index + 1} 行内容`}
                  rows={3}
                  maxLength={2000}
                  className={scriptFieldClass}
                  value={line.text}
                  onCompositionStart={() => {
                    composing.current = true
                  }}
                  onCompositionEnd={(event) => {
                    composing.current = false
                    patch(line.id, { text: event.currentTarget.value })
                  }}
                  onChange={(event) => patch(line.id, { text: event.target.value })}
                />
              </div>
            ))}
            {!draft.length && <p className="py-3 text-muted-foreground">暂无对白或旁白</p>}
          </div>
          {error && <Alert className="py-2">{error}</Alert>}
          <div className="mt-3 flex flex-wrap gap-2">
            {(['speech', 'voiceover'] as const).map((kind) => (
              <Button
                key={kind}
                size="sm"
                variant="ghost"
                disabled={draft.length >= 50}
                onClick={() => setDraft([...draft, { id: crypto.randomUUID(), kind, text: '' }])}
              >
                <Plus className="size-3.5" />
                {kind === 'speech' ? '对白' : '旁白'}
              </Button>
            ))}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={finish}>
              保存
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
