import { useRef } from 'react'
import { AudioLines, X } from 'lucide-react'
import type { components } from '@opengencanvas/contracts'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'

export function AudioReference({
  asset,
  disabled,
  busy,
  onUpload,
  onRemove,
}: {
  asset?: components['schemas']['AudioAsset']
  disabled: boolean
  busy: boolean
  onUpload: (file: File) => void
  onRemove: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="flex items-center gap-1">
      <input
        ref={input}
        type="file"
        accept="audio/mpeg,audio/wav,.mp3,.wav"
        className="hidden"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) onUpload(file)
        }}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Spinner className="size-3.5" /> : <AudioLines className="size-3.5" />}
        {asset ? '更换参考音频' : '添加参考音频'}
      </Button>
      {asset && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="移除参考音频"
          disabled={disabled || busy}
          onClick={onRemove}
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  )
}
