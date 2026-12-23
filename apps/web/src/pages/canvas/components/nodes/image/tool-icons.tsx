import type { ReactNode } from 'react'

type GlyphProps = { className?: string }

function Glyph({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {children}
    </svg>
  )
}

export function AnnotateIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M8 4.5H5.5a1 1 0 0 0-1 1V8M16 4.5h2.5a1 1 0 0 1 1 1V8M8 19.5H5.5a1 1 0 0 1-1-1V16M16 19.5h2.5a1 1 0 0 0 1-1V16" />
      <circle cx="12" cy="10" r="2.2" />
      <path d="M12 12.2v5.3M9.8 15.3 12 17.5l2.2-2.2" />
    </Glyph>
  )
}

export function MultiAngleIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="m12 8.3 3.2 1.8v3.8L12 15.7l-3.2-1.8v-3.8L12 8.3Z" />
      <path d="m8.8 10.1 3.2 1.8 3.2-1.8M12 11.9v3.8" />
      <path d="M5.1 8.2A8.1 8.1 0 0 1 18 5.7l1.2 1.2M18.9 5v2.7h-2.7M18.9 15.8A8.1 8.1 0 0 1 6 18.3l-1.2-1.2M5.1 19v-2.7h2.7" />
    </Glyph>
  )
}

export function RedrawIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M4.5 18.2V20h1.8L17.8 8.5l-2.3-2.3L4.5 18.2Z" />
      <path d="m13.8 7.9 2.3 2.3M5 5h6M5 9h4" />
      <path d="m16.8 4.9.7-.7a1.6 1.6 0 0 1 2.3 2.3l-.7.7" />
    </Glyph>
  )
}

export function EraseIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="m5.1 14.2 8-8a2 2 0 0 1 2.8 0l2 2a2 2 0 0 1 0 2.8l-6.8 6.8H8.7a2 2 0 0 1-1.4-.6l-2.2-2.1a.7.7 0 0 1 0-.9Z" />
      <path d="m9.6 9.7 4.7 4.7M11.1 17.8H20" />
    </Glyph>
  )
}

export function HdIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="3" />
      <path d="M7 9v6M11 9v6M7 12h4M14 9h1.4a3 3 0 0 1 0 6H14V9Z" />
    </Glyph>
  )
}

export function EnhanceIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="m12 3 .8 2.7A4.8 4.8 0 0 0 16 9l2.7.8-2.7.8a4.8 4.8 0 0 0-3.2 3.2L12 16.5l-.8-2.7A4.8 4.8 0 0 0 8 10.6l-2.7-.8L8 9a4.8 4.8 0 0 0 3.2-3.3L12 3Z" />
      <path d="m18.8 14.5.4 1.2a2.4 2.4 0 0 0 1.3 1.3l1.2.4-1.2.4a2.4 2.4 0 0 0-1.3 1.3l-.4 1.2-.4-1.2a2.4 2.4 0 0 0-1.3-1.3l-1.2-.4 1.2-.4a2.4 2.4 0 0 0 1.3-1.3l.4-1.2Z" />
    </Glyph>
  )
}

export function ExpandIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M9 4.5H5.5a1 1 0 0 0-1 1V9M15 4.5h3.5a1 1 0 0 1 1 1V9M9 19.5H5.5a1 1 0 0 1-1-1V15M15 19.5h3.5a1 1 0 0 0 1-1V15" />
      <path d="m9.5 9.5-3-3M14.5 9.5l3-3M9.5 14.5l-3 3M14.5 14.5l3 3" />
    </Glyph>
  )
}

export function LightingIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M9 4.5h6M10 4.5 8.2 10h7.6L14 4.5" />
      <path d="M7.5 10h9M12 13v2.5M8.2 14.2l-1.7 1.7M15.8 14.2l1.7 1.7M6 19.5h12" />
      <circle cx="12" cy="18.2" r=".7" fill="currentColor" stroke="none" />
    </Glyph>
  )
}

export function CropIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="M7 3.5v12a1.5 1.5 0 0 0 1.5 1.5h12M3.5 7H15a2 2 0 0 1 2 2v11.5" />
      <path d="M3.5 17H7M17 3.5V7" />
    </Glyph>
  )
}

export function CutoutIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" strokeDasharray="2.4 2.4" />
      <circle cx="12" cy="9" r="2.4" />
      <path d="M7.5 18a4.5 4.5 0 0 1 9 0" />
      <path d="m17.5 5.5 1 1M5.5 17.5l1 1" />
    </Glyph>
  )
}

export function NineGridIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </Glyph>
  )
}

export function LayerSeparateIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <path d="m12 3.8 7 3.7-7 3.7-7-3.7 7-3.7Z" />
      <path d="m5 12 7 3.7 7-3.7M5 16.5l7 3.7 7-3.7" />
      <path d="M3 11V7.5M3 7.5 1.7 8.8M3 7.5l1.3 1.3M21 13v3.5M21 16.5l-1.3-1.3M21 16.5l1.3-1.3" />
    </Glyph>
  )
}

export function SpeechEmotionIcon(props: GlyphProps) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14.5a4.5 4.5 0 0 0 8 0" />
      <circle cx="8.5" cy="9" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="9" r="0.8" fill="currentColor" stroke="none" />
    </Glyph>
  )
}

export function ImagePresetIcon({ className }: GlyphProps) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <path d="m17.5 2.5 4.5 4.5-4.5 4.5L13 7Z" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  )
}
