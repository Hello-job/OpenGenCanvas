import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import {
  AudioLines,
  ArrowDown,
  ArrowUp,
  AtSign,
  Image,
  Plus,
  AlignLeft,
  Video,
  X,
} from 'lucide-react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import {
  scriptInputCandidates,
  scriptInputReferences,
  type ScriptInputReference,
} from '@/pages/canvas/editor/script/inputs'
import type { CanvasDocument } from '@/pages/canvas/editor/document'

export function ScriptInputs({
  document,
  nodeId,
  disabled = false,
  onAdd,
  onRemove,
  onReorder,
  onMention,
}: {
  document: CanvasDocument
  nodeId: string
  disabled?: boolean
  onAdd: (sourceId: string) => void
  onRemove: (edgeId: string) => void
  onReorder: (sourceIds: string[]) => void
  onMention: (reference: ScriptInputReference) => void
}) {
  const references = scriptInputReferences(document, nodeId)
  const candidates = scriptInputCandidates(document, nodeId)
  const move = (index: number, offset: number) => {
    const ids = references.map((reference) => reference.nodeId)
    const target = index + offset
    if (disabled || target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    onReorder(ids)
  }
  return (
    <div
      data-canvas-controls
      className="nodrag nopan nowheel flex min-h-16 flex-wrap items-start gap-3 pt-7 pr-10 text-sm"
    >
      {references.map((reference, index) => {
        const Icon =
          reference.kind === 'text'
            ? AlignLeft
            : reference.kind === 'image'
              ? Image
              : reference.kind === 'audio'
                ? AudioLines
                : Video
        return (
          <div key={reference.edgeId} className="group/reference relative size-12 shrink-0">
            <Popover.Root>
              <Tooltip
                side="top"
                align="start"
                content={
                  reference.text ||
                  (reference.kind === 'video'
                    ? `${reference.name} · 默认原生理解画面、音轨和时间；抽帧备用模式仅含画面`
                    : reference.name)
                }
                className="max-h-40 max-w-72 overflow-hidden text-sm leading-relaxed whitespace-pre-wrap"
              >
                <Popover.Trigger asChild>
                  <Button
                    variant="ghost"
                    className="size-12 overflow-hidden rounded-lg bg-surface-hover p-0 text-contrast hover:bg-soft"
                    disabled={disabled}
                    aria-label={`${reference.name}引用操作`}
                  >
                    {reference.kind === 'image' && reference.media ? (
                      <CanvasPreviewImage
                        asset={reference.media}
                        alt={reference.name}
                        className="size-full object-cover"
                      />
                    ) : (
                      <Icon className="size-3.5" aria-hidden="true" />
                    )}
                  </Button>
                </Popover.Trigger>
              </Tooltip>
              <Popover.Portal>
                <Popover.Content
                  align="start"
                  sideOffset={6}
                  aria-label={`${reference.name}引用操作`}
                  className="z-[1500] w-36 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={disabled}
                    onClick={() => onMention(reference)}
                  >
                    <AtSign className="size-3.5" />
                    提及
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={disabled || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="size-3.5" />
                    上移
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={disabled || index === references.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="size-3.5" />
                    下移
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={disabled}
                    onClick={() => onRemove(reference.edgeId)}
                  >
                    <X className="size-3.5" />
                    移除引用
                  </Button>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <IconButton
              className="absolute -top-2 -right-2 size-8 text-contrast"
              aria-label={`移除${reference.name}引用`}
              disabled={disabled}
              onClick={() => onRemove(reference.edgeId)}
            >
              <X className="rounded-full border border-white bg-surface-hover" />
            </IconButton>
          </div>
        )
      })}
      <Popover.Root>
        <Popover.Trigger asChild>
          <IconButton
            className="size-12 rounded-lg text-muted-foreground hover:bg-contrast/5"
            disabled={disabled}
            aria-label="添加参考"
            title="添加参考"
          >
            <Plus />
          </IconButton>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            aria-label="画布输入"
            className="z-[1500] w-60 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
          >
            <div className="tiny-scrollbar max-h-60 overflow-auto">
              {candidates.map((candidate) => {
                const Icon =
                  candidate.type === 'text'
                    ? AlignLeft
                    : candidate.type === 'image'
                      ? Image
                      : candidate.type === 'audio'
                        ? AudioLines
                        : Video
                return (
                  <Button
                    key={candidate.id}
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={disabled}
                    onClick={() => onAdd(candidate.id)}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate">{candidate.name}</span>
                  </Button>
                )
              })}
              {!candidates.length && (
                <p className="px-3 py-2 text-muted-foreground">暂无可添加的输入</p>
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
