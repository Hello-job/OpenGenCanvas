import type { ComponentProps } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { videoGuidanceMessages as messages } from '@/i18n/messages/video-guidance'
import type { CinemaPalette } from '@/pages/canvas/editor/cinema-look'
import './toolbar.css'

type ToolButtonProps = ComponentProps<typeof Button> & {
  kind: keyof typeof messages.titles
  selection?: string
  displayValue?: string
  cover?: string
  palette?: CinemaPalette
  irisAngle?: number
}

export function CinemaToolButton({
  kind,
  selection,
  displayValue = selection,
  cover,
  palette,
  irisAngle = 12,
  children,
  ...trigger
}: ToolButtonProps) {
  const title = messages.titles[kind]
  function preview() {
    if (kind === 'style' && cover) {
      return <img className="size-full object-cover" src={cover} alt="" />
    }
    if (kind === 'palette' && palette) {
      return palette.colors.map((color, i) => (
        <span key={i} className="flex-1" style={{ backgroundColor: color }} />
      ))
    }
    if (children) return children
    // Camera and settings without a cover show just the inner disc.
    const camera = kind === 'camera'
    return (
      <>
        <span
          className="cinema-toolbar-core"
          style={camera ? { transform: `rotate(${irisAngle}deg)` } : undefined}
        />
        {camera && <span className="cinema-toolbar-glint" />}
      </>
    )
  }

  return (
    <Button
      variant="ghost"
      className="reel-trigger @container h-12 min-w-0 rounded-[var(--radius-content)] px-0 text-left text-xs font-medium text-muted-foreground"
      aria-label={selection ? title + '：' + selection : title}
      title={selection || title}
      {...trigger}
    >
      <span className="flex w-full min-w-0 items-center gap-[5px] pr-[5px] pl-[7px] @max-[122px]:gap-1 @max-[122px]:pr-[3px] @max-[122px]:pl-[5px] @max-[112px]:flex-col @max-[112px]:gap-0.5 @max-[112px]:px-0 @max-[112px]:text-[11px]">
        <span className="cinema-toolbar-dial" data-dial={kind} aria-hidden>
          {selection ? (
            <span className="cinema-toolbar-face">{preview()}</span>
          ) : (
            <span className="cinema-toolbar-bezel" />
          )}
        </span>
        {selection ? (
          <span className="flex max-w-full min-w-0 flex-col gap-px">
            <span className="text-[11px]/[14px] font-normal text-soft @max-[112px]:hidden">
              {title}
            </span>
            <span className="truncate text-xs/[17px] text-foreground @max-[122px]:text-[11px] @max-[112px]:leading-[14px] @max-[57px]:tracking-[-0.05em]">
              {displayValue}
            </span>
          </span>
        ) : (
          <span>{title}</span>
        )}
      </span>
    </Button>
  )
}
