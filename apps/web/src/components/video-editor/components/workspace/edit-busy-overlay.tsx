import { useLayoutEffect, useRef } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useI18n } from '../../video-editor-context'

export function EditBusyOverlay({
  label,
  onCancel,
}: {
  label: 'loading' | 'separatingAudio'
  onCancel: () => void
}) {
  const { t } = useI18n()
  const cancel = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    cancel.current?.focus()
  }, [])
  return (
    <div className="absolute inset-0 z-[1610] grid place-items-center bg-background/70 p-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-5 rounded-content border border-border bg-surface-raised p-6 shadow-panel">
        <div role="status" className="flex flex-col items-center gap-3 text-center">
          <Spinner
            aria-hidden="true"
            aria-label={undefined}
            role="presentation"
            className="size-6 text-muted-foreground motion-reduce:animate-none"
          />
          <span>{t(`videoEditor.${label}`)}</span>
        </div>
        <Button
          ref={cancel}
          onKeyDown={(event) => event.stopPropagation()}
          variant="ghost"
          onClick={onCancel}
        >
          {t('videoEditor.cancel')}
        </Button>
      </div>
    </div>
  )
}
