import { useId, useRef, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/video-editor/components/controls/dialog'
import { Textarea } from '@/components/video-editor/components/controls/textarea'
import { useI18n } from '../../video-editor-context'

type SubtitleEntryProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  disabled: boolean
  onCreate: (text: string) => void
}

export function SubtitleEntryDialog({ open, onOpenChange, ...props }: SubtitleEntryProps) {
  const { t } = useI18n()
  const opener = useRef<HTMLElement | null>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showOverlay={false}
        closeLabel={t('videoEditor.closeSubtitleDialog')}
        closeButtonClassName="text-muted-foreground"
        aria-describedby={undefined}
        className="video-editor z-[1610] max-h-[85dvh] max-w-[420px] overflow-y-auto p-6 text-sm"
        onKeyDown={(event) => event.stopPropagation()}
        onEscapeKeyDown={(event) => {
          if (event.isComposing) event.preventDefault()
        }}
        onOpenAutoFocus={() => {
          opener.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          opener.current?.focus({ preventScroll: true })
        }}
      >
        <DialogTitle className="mb-4 pr-8 text-sm leading-6 font-semibold">
          {t('videoEditor.addManualSubtitle')}
        </DialogTitle>
        <SubtitleEntryForm {...props} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  )
}

function SubtitleEntryForm({ disabled, onCreate, onOpenChange }: Omit<SubtitleEntryProps, 'open'>) {
  const { t } = useI18n()
  const errorId = useId()
  const [text, setText] = useState('')
  const tooLong = text.length > 1000
  const canCreate = !disabled && !tooLong && Boolean(text.trim())
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!canCreate) return
        onCreate(text)
        onOpenChange(false)
      }}
    >
      <Textarea
        name="subtitle"
        required
        disabled={disabled}
        dir="auto"
        rows={3}
        value={text}
        aria-label={t('videoEditor.subtitleText')}
        placeholder={t('videoEditor.subtitlePlaceholder')}
        aria-invalid={tooLong || undefined}
        aria-describedby={tooLong ? errorId : undefined}
        className="field-sizing-content max-h-[min(40dvh,15rem)] min-h-22 resize-none overflow-y-auto bg-surface py-3 leading-5 placeholder:text-muted-foreground focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-foreground/40 aria-invalid:ring-error"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key !== 'Enter' ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return
          event.preventDefault()
          if (canCreate) event.currentTarget.form?.requestSubmit()
        }}
      />
      {tooLong && (
        <p id={errorId} role="alert" className="text-error">
          {t('videoEditor.subtitleTooLong')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          className="rounded-control text-muted-foreground"
          onClick={() => onOpenChange(false)}
        >
          {t('videoEditor.cancel')}
        </Button>
        <Button type="submit" className="min-w-18 rounded-control" disabled={!canCreate}>
          {t('videoEditor.add')}
        </Button>
      </div>
    </form>
  )
}
