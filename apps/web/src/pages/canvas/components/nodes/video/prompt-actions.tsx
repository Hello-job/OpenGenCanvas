import { useContext, useState } from 'react'
import { useStore } from 'zustand'
import { Check, Copy, Ellipsis, FilePenLine, ScanText, Plus, X } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { canvasMessages } from '@/i18n/messages/canvas'
import { PersistenceContext, useCanvasEditor } from '../../context'
import type { CanvasNode } from '../../../editor/document'

const t = canvasMessages.videoPrompt
const trigger =
  'h-6 shrink-0 gap-1 rounded-lg bg-contrast/5 px-2 text-xs font-normal text-soft hover:bg-surface-hover data-[state=open]:bg-accent'
const item =
  'h-8 w-full justify-start gap-2 rounded-control px-2 text-left text-sm font-normal hover:bg-surface-hover'
const menu =
  'nodrag nowheel nopan z-[1200] max-h-[min(360px,var(--radix-popover-content-available-height))] max-w-[calc(100vw-24px)] overflow-y-auto border border-border bg-popover shadow-panel'

function readPresets(key: string): string[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(values)
      ? values.filter((v): v is string => typeof v === 'string' && !!v.trim())
      : []
  } catch {
    return []
  }
}

export function VideoPromptActions({
  node,
  insertText,
  disabled,
  canIdentify,
  identify,
}: {
  node: CanvasNode
  insertText: (value: string) => void
  disabled: boolean
  canIdentify: boolean
  identify: () => void
}) {
  const scope = useStore(useCanvasEditor().session, (s) => s.scopeId)
  const user = useContext(PersistenceContext)?.userId
  const key = 'opengencanvas.video.prompts.' + JSON.stringify([user, scope])
  const prompt = node.data.prompt.trim()
  const [panel, setPanel] = useState<'presets' | 'more'>()
  const [copied, setCopied] = useState('')
  const [stored, setStored] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  function toggle(name: 'presets' | 'more', open: boolean) {
    if (!open) {
      setPanel((current) => (current === name ? undefined : current))
      return
    }
    setStored(readPresets(key))
    setPanel(name)
    setCopied('')
    setQuery('')
    setError('')
  }
  function update(next: string[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setStored(next)
      setError('')
      setQuery('')
    } catch {
      setError(t.presetError)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(node.data.prompt)
      setCopied(prompt)
      setError('')
    } catch {
      setError(canvasMessages.copyPromptFailed)
    }
  }
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  const templates = t.templates.filter(([label, content]) => matches(label + content))
  const mine = stored.filter(matches)
  function add(text: string) {
    setPanel(undefined)
    insertText(text)
  }
  return (
    <>
      <Popover.Root
        open={panel === 'presets' && !disabled}
        onOpenChange={(value) => toggle('presets', value)}
      >
        <Popover.Trigger asChild>
          <Button variant="ghost" size="sm" disabled={disabled} className={trigger}>
            <FilePenLine size={13} />
            {t.presets}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            cornerRadius="menu"
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={12}
            updatePositionStrategy="always"
            aria-label={t.presets}
            data-canvas-controls
            className={menu + ' w-80 space-y-1 p-2 text-sm'}
            onKeyDown={(e) => e.stopPropagation()}
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <input
              type="search"
              className="h-8 w-full rounded-control bg-field px-2"
              placeholder={t.presetSearch}
              aria-label={t.presetSearch}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
            {templates.map(([label, text]) => (
              <Button
                key={label}
                variant="ghost"
                className={item + ' h-auto flex-col items-start gap-0.5 py-1.5 whitespace-normal'}
                onClick={() => add(text)}
              >
                <span>{label}</span>
                <span className="line-clamp-2 text-xs leading-5 text-soft">{text}</span>
              </Button>
            ))}
            <div className="flex items-center justify-between border-t border-line px-2 pt-2 text-xs">
              {t.mine}
              <span className="text-muted-foreground">{t.savedHere}</span>
            </div>
            {!stored.length && !query && (
              <p className="px-2 py-1 text-xs text-soft">{t.emptyPresets}</p>
            )}
            {!templates.length && !mine.length && (
              <p className="px-2 py-1 text-xs text-soft">{t.noPresetMatch}</p>
            )}
            {mine.map((text) => (
              <div key={text} className="flex items-center">
                <Button
                  variant="ghost"
                  className={item + ' min-w-0 flex-1'}
                  title={text}
                  onClick={() => add(text)}
                >
                  <span className="truncate">{text}</span>
                </Button>
                <IconButton
                  aria-label={t.removePreset}
                  className="size-7"
                  onClick={() => update(stored.filter((v) => v !== text))}
                >
                  <X />
                </IconButton>
              </div>
            ))}
            <Button
              variant="ghost"
              className={item}
              disabled={!prompt || stored.includes(prompt)}
              onClick={() => update([prompt, ...stored])}
            >
              <Plus size={14} />
              {t.savePreset}
            </Button>
            {error && <FormError>{error}</FormError>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Popover.Root
        open={panel === 'more' && !disabled}
        onOpenChange={(value) => toggle('more', value)}
      >
        <Popover.Trigger asChild>
          <Button variant="ghost" size="sm" disabled={disabled} className={trigger}>
            <Ellipsis size={14} />
            {t.more}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            cornerRadius="menu"
            side="top"
            align="end"
            sideOffset={6}
            collisionPadding={12}
            updatePositionStrategy="always"
            aria-label={t.promptTools}
            data-canvas-controls
            className={menu + ' w-44 p-1.5'}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Button variant="ghost" className={item} disabled={!prompt} onClick={() => void copy()}>
              {copied && copied === prompt ? (
                <>
                  <Check size={14} />
                  {canvasMessages.promptCopied}
                </>
              ) : (
                <>
                  <Copy size={14} />
                  {canvasMessages.copyPrompt}
                </>
              )}
            </Button>
            <Button
              variant="ghost"
              className={item}
              disabled={!canIdentify || !prompt}
              onClick={() => {
                identify()
                setPanel(undefined)
              }}
            >
              <ScanText size={14} />
              {canvasMessages.promptControls.identify}
              <kbd className="ml-auto text-xs text-soft">Tab</kbd>
            </Button>
            {error && <FormError>{error}</FormError>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  )
}
