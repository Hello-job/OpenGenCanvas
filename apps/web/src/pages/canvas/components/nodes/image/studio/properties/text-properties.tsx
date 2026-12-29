import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Italic,
  Strikethrough,
  Underline,
} from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { EditorSession } from '../use-editor-session'
import type { TextElement } from '../document/types'
import { usePropertyMenu } from './use-property-menu'
import { ColorPicker } from './color-picker'
import { StrokeColorButton } from './stroke-color-button'

const TEXT_FONT_OPTIONS = [
  { label: 'open sans', family: 'Open Sans', weight: 400 },
  { label: 'open sans bold', family: 'Open Sans', weight: 700 },
  { label: 'open sans ultra-bold', family: 'Open Sans', weight: 800 },
  { label: 'pt serif', family: 'PT Serif', weight: 400 },
  { label: 'poppins', family: 'Poppins', weight: 400 },
  { label: 'poppins bold', family: 'Poppins', weight: 700 },
  { label: 'poppins light', family: 'Poppins', weight: 300 },
  { label: 'poppins semi-bold', family: 'Poppins', weight: 600 },
  { label: 'poppins heavy', family: 'Poppins', weight: 800 },
  { label: 'cinzel', family: 'Cinzel', weight: 400 },
  { label: 'anton', family: 'Anton', weight: 400 },
  { label: 'harmattan', family: 'Harmattan', weight: 400 },
  { label: 'Abril Fatface', family: 'Abril Fatface', weight: 400 },
  { label: 'Noto Serif', family: 'Noto Serif', weight: 400 },
  { label: 'Noto Sans Display', family: 'Noto Sans Display', weight: 400 },
  { label: 'barlow', family: 'Barlow', weight: 400 },
  { label: 'Roboto', family: 'Roboto', weight: 400 },
  { label: 'Arimo', family: 'Arimo', weight: 400 },
  { label: 'Montserrat', family: 'Montserrat', weight: 400 },
] as const

const alignment = {
  left: { Icon: AlignLeft, next: 'center' },
  center: { Icon: AlignCenter, next: 'right' },
  right: { Icon: AlignRight, next: 'left' },
} as const

export function TextProperties({
  selectedElement,
  updateSelectedText,
  beginPropertyDrag,
}: {
  selectedElement: TextElement
  updateSelectedText: EditorSession['layers']['updateSelectedText']
  beginPropertyDrag: EditorSession['doc']['history']['beginPropertyDrag']
}) {
  const { t } = useI18n()
  const font = usePropertyMenu()
  const spacing = usePropertyMenu()
  const color = usePropertyMenu()
  const { Icon: AlignIcon } = alignment[selectedElement.textAlign ?? 'left']
  return (
    <div className="flex h-full items-center gap-1">
      <div className="relative" {...font.panelProps}>
        <button
          type="button"
          onClick={font.toggle}
          className="flex h-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted"
          {...font.triggerProps}
        >
          {TEXT_FONT_OPTIONS.find(
            (option) =>
              option.family === (selectedElement.fontFamily ?? 'Open Sans') &&
              (option.weight ?? 400) === (selectedElement.fontWeight ?? 400),
          )?.label ??
            selectedElement.fontFamily ??
            'Open Sans'}
        </button>
        {font.open && (
          <div className="absolute top-full left-0 z-50 mt-2 w-48 rounded-content border border-line bg-surface-raised p-2 text-sm text-foreground shadow-2xl">
            <div className="scrollbar-hidden max-h-64 overflow-y-auto pr-1">
              {TEXT_FONT_OPTIONS.map((option) => (
                <button
                  key={option.label}
                  type="button"
                  onClick={() => {
                    updateSelectedText({
                      fontFamily: option.family,
                      fontWeight: option.weight,
                    })
                    font.close()
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-control px-2 py-2 text-left text-soft hover:bg-accent',
                    selectedElement.fontFamily === option.family &&
                      (selectedElement.fontWeight ?? 400) === (option.weight ?? 400) &&
                      'bg-secondary text-foreground',
                  )}
                  style={{
                    fontFamily: option.family,
                    fontWeight: option.weight,
                  }}
                >
                  <span>{option.label}</span>
                  {selectedElement.fontFamily === option.family &&
                    (selectedElement.fontWeight ?? 400) === (option.weight ?? 400) && (
                      <Check className="h-3 w-3 text-soft" />
                    )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() =>
          updateSelectedText({
            fontWeight: selectedElement.fontWeight === 700 ? 400 : 700,
          })
        }
        className={cn(
          'flex size-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted',
          selectedElement.fontWeight === 700 && 'bg-surface',
        )}
      >
        <Bold className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={() =>
          updateSelectedText({
            fontStyle: selectedElement.fontStyle === 'italic' ? 'normal' : 'italic',
          })
        }
        className={cn(
          'flex size-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted',
          selectedElement.fontStyle === 'italic' && 'bg-surface',
        )}
      >
        <Italic className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={() =>
          updateSelectedText({
            underline: !selectedElement.underline,
          })
        }
        className={cn(
          'flex size-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted',
          selectedElement.underline && 'bg-surface',
        )}
      >
        <Underline className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={() =>
          updateSelectedText({
            strike: !selectedElement.strike,
          })
        }
        className={cn(
          'flex size-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted',
          selectedElement.strike && 'bg-surface',
        )}
      >
        <Strikethrough className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          const nextAlign = selectedElement.textAlign
            ? alignment[selectedElement.textAlign].next
            : 'left'
          updateSelectedText({ textAlign: nextAlign })
        }}
        className="flex size-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted"
      >
        <AlignIcon className="size-4" />
      </button>
      <div className="relative" {...spacing.panelProps}>
        <button
          type="button"
          aria-label="文字间距"
          onClick={spacing.toggle}
          className={cn(
            'flex h-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted',
            spacing.open && 'bg-surface',
          )}
          {...spacing.triggerProps}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="lucide lucide-letter-text"
            aria-hidden="true"
          >
            <path d="M15 12h6"></path>
            <path d="M15 6h6"></path>
            <path d="m3 13 3.553-7.724a.5.5 0 0 1 .894 0L11 13"></path>
            <path d="M3 18h18"></path>
            <path d="M3.92 11h6.16"></path>
          </svg>
        </button>
        {spacing.open && (
          <div className="absolute top-full left-full z-50 mt-2 w-48 rounded-navigation border border-line bg-popover p-3 text-sm text-soft">
            <div className="mb-2 flex items-center justify-between">
              <span>{t('canvas.imageEditor.letterSpacing')}</span>
              <span>{(selectedElement.letterSpacing ?? 0).toFixed(0)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={20}
              value={selectedElement.letterSpacing ?? 0}
              onChange={(event) =>
                updateSelectedText({
                  letterSpacing: Number(event.target.value),
                })
              }
              className="w-full"
            />
            <div className="mt-3 flex items-center justify-between">
              <span>{t('canvas.imageEditor.lineHeight')}</span>
              <span>{(selectedElement.lineHeight ?? 1.2).toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.8}
              max={3}
              step={0.05}
              value={selectedElement.lineHeight ?? 1.2}
              onChange={(event) =>
                updateSelectedText({
                  lineHeight: Number(event.target.value),
                })
              }
              className="w-full"
            />
          </div>
        )}
      </div>
      <div className="relative" {...color.panelProps}>
        <StrokeColorButton menu={color} color={selectedElement.stroke} />

        {color.open && (
          <div className="absolute top-full left-full z-40 mt-2 w-60 rounded-content border border-line bg-popover p-3 text-sm shadow-2xl">
            <ColorPicker
              value={selectedElement.stroke}
              onChange={(stroke) => updateSelectedText({ stroke })}
              onBeginDrag={beginPropertyDrag}
              variant="text"
            />
          </div>
        )}
      </div>
    </div>
  )
}
