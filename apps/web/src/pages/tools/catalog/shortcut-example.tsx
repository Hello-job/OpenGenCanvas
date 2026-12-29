import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { ImageShortcut } from '@opengencanvas/client/lib/tool-catalog'
import { shortcutComparisons } from '@opengencanvas/client/lib/tool-media'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function ShortcutExample({
  tool,
  choose,
  disabled,
}: {
  tool: ImageShortcut
  choose: (url: string) => void
  disabled: boolean
}) {
  const [split, setSplit] = useState(50)
  const source = useToolMedia()
  const slot = `example.shortcut.${tool.id}`
  const original = source(`${slot}.source`, tool.example)
  const comparison = shortcutComparisons[tool.id]
  const after = comparison && source(`${slot}.result`, comparison)
  return (
    <section
      aria-label="工具示例"
      className="relative isolate aspect-video w-[360px] max-w-full overflow-hidden rounded-2xl bg-card"
    >
      <img
        src={after ? original : source(`${slot}.preview`, tool.cover)}
        alt={tool.name + '效果示例'}
        className="size-full object-cover"
      />
      {after && (
        <>
          <div
            aria-hidden
            className="absolute inset-0 bg-[#ddd] bg-[conic-gradient(#fff_25%,transparent_0_50%,#fff_0_75%,transparent_0)] bg-size-[16px_16px]"
            style={{ clipPath: 'inset(0 0 0 ' + split + '%)' }}
          >
            <img src={after} alt="" className="size-full object-cover" />
          </div>
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow"
            style={{ left: split + '%' }}
          />
          <input
            type="range"
            aria-label="原图与效果对比"
            min={0}
            max={100}
            value={split}
            onChange={(e) => setSplit(Number(e.target.value))}
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0 focus-visible:opacity-100"
          />
        </>
      )}
      <Button
        variant="ghost"
        size="sm"
        aria-label="使用示例图片"
        disabled={disabled}
        onClick={() => choose(original)}
        className="absolute right-2 bottom-2 gap-2 rounded-lg bg-black/65 px-2 text-white hover:bg-black/85"
      >
        <img alt="" src={original} className="size-5 rounded object-cover" />
        使用示例
      </Button>
    </section>
  )
}
