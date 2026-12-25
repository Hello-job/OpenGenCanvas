import { forwardRef, type ReactNode, type SVGProps } from 'react'

export type ProductIconProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & {
  size?: number | string
  absoluteStrokeWidth?: boolean
}

// Platform navigation and content glyphs share a 24-unit drawing grid.
// Shapes are authored here; no runtime icon-library dependency is required.
function createProductIcon(name: string, drawing: ReactNode) {
  const Icon = forwardRef<SVGSVGElement, ProductIconProps>(function ProductIcon(
    { size = 14, strokeWidth = 1.8, absoluteStrokeWidth, children, ...props },
    ref,
  ) {
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={
          absoluteStrokeWidth && Number(size) > 0
            ? (Number(strokeWidth) * 24) / Number(size)
            : strokeWidth
        }
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={props['aria-label'] || props['aria-labelledby'] ? undefined : true}
        focusable="false"
        {...props}
      >
        {drawing}
        {children}
      </svg>
    )
  })
  Icon.displayName = name
  return Icon
}

export const WorkbenchIcon = createProductIcon(
  'WorkbenchIcon',
  <path d="M12 2.5c1.9 4.9 4.6 7.6 9.5 9.5-4.9 1.9-7.6 4.6-9.5 9.5C10.1 16.6 7.4 13.9 2.5 12c4.9-1.9 7.6-4.6 9.5-9.5Z" />,
)
export const ExploreIcon = createProductIcon(
  'ExploreIcon',
  <>
    <circle cx="12" cy="12" r="9.4" />
    <path
      data-sidebar-part="needle"
      d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"
      fill="currentColor"
      stroke="none"
    />
  </>,
)
export const ToolsIcon = createProductIcon(
  'ToolsIcon',
  <g fill="currentColor" stroke="none">
    <circle data-sidebar-part="tool-dot" cx="6.2" cy="6.2" r="4.3" />
    <circle data-sidebar-part="tool-dot" cx="16.8" cy="6.2" r="4.3" />
    <circle data-sidebar-part="tool-dot" cx="6.2" cy="16.8" r="4.3" />
    <path
      data-sidebar-part="tool-sparkle"
      d="M16.8 11.7c1 2.7 2.4 4.2 5.1 5.1-2.7 1-4.1 2.4-5.1 5.1-1-2.7-2.4-4.1-5.1-5.1 2.7-.9 4.1-2.4 5.1-5.1Z"
    />
  </g>,
)
export const AssetsIcon = createProductIcon(
  'AssetsIcon',
  <>
    <path d="M2.7 8.1V6.5c0-1.4 1-2.3 2.4-2.3h5l2.3 2.6h6.4c1.4 0 2.4 1 2.4 2.4v8.9c0 1.4-1 2.3-2.4 2.3H5.1c-1.4 0-2.4-.9-2.4-2.3v-10z" />
    <path d="M3 10.4h17.8" />
  </>,
)
export const CreateIcon = createProductIcon(
  'CreateIcon',
  <>
    <path d="M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6" />
    <path d="m10 14 1-4L18 3l3 3-7 7-4 1Zm6-9 3 3M7 17h7" />
  </>,
)

export const ImageIcon = createProductIcon(
  'ImageIcon',
  <>
    <path d="M13 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8M17 3h4v4" />
    <path d="m3 17 6-6 5 5 3-3 4 4" />
    <circle cx="8" cy="7" r="1.5" fill="currentColor" stroke="none" />
  </>,
)

export const ImageSparkleIcon = createProductIcon(
  'ImageSparkleIcon',
  <>
    <path d="M12 20.5H6a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v5M3.5 16.4l4.6-4.5a1.5 1.5 0 0 1 2.1 0l2.5 2.4" />
    <circle cx="15" cy="8.1" r="1.4" fill="currentColor" stroke="none" />
    <path
      d="M18.5 12.8q1.3 3.7 5 5-3.7 1.3-5 5-1.3-3.7-5-5 3.7-1.3 5-5Z"
      fill="currentColor"
      stroke="none"
    />
  </>,
)

export const AddImageIcon = createProductIcon(
  'AddImageIcon',
  <>
    <path d="M12 20.5h-6a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v5M3.5 16.4l4.6-4.5a1.5 1.5 0 0 1 2.1 0l2.5 2.4" />
    <circle cx="15" cy="8.1" r="1.4" fill="currentColor" stroke="none" />
    <path d="M18.2 14.8v6.5M15 18h6.5" />
  </>,
)

export const VideoIcon = createProductIcon(
  'VideoIcon',
  <>
    <path d="M13 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8M17 3h4v4" />
    <path d="m10 8 7 4-7 4V8Z" fill="currentColor" stroke="none" />
  </>,
)

export const StageIcon = createProductIcon(
  'StageIcon',
  <>
    <path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm-9 5 9 5 9-5M12 12v10" />
    <path
      data-sidebar-part="stage-face"
      d="m8 10 4-2 4 2-4 2-4-2Z"
      fill="currentColor"
      stroke="none"
    />
    <path d="M7 14v3l3 1.5" />
  </>,
)

export const CanvasIcon = createProductIcon(
  'CanvasIcon',
  <>
    <path data-sidebar-part="canvas-grid" d="M6 2.8v18.4M17.8 2.8v8.5M2.8 6h18.4M2.8 17.8H12" />
    <path
      data-sidebar-part="canvas-sparkle"
      d="M18 13.4c.6 2 1.6 3.1 3.7 3.8-2.1.7-3.1 1.7-3.7 3.8-.8-2.1-1.8-3.1-3.8-3.8 2-.7 3-1.8 3.8-3.8Z"
      fill="currentColor"
      stroke="none"
    />
  </>,
)
export const TextIcon = createProductIcon(
  'TextIcon',
  <>
    <path d="M4 7V4h16v3M12 4v16M8 20h8" />
    <path d="M4 11v5m16-5v5" />
  </>,
)

export const ScriptIcon = createProductIcon(
  'ScriptIcon',
  <>
    <path d="M14 3H5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9l-6-6Z" />
    <path d="M14 3v6h6M8 8h2M8 13h8M8 17h5" />
  </>,
)

export const AudioIcon = createProductIcon(
  'AudioIcon',
  <>
    <path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4" />
    <path d="M10 9h4v6h-4z" fill="currentColor" stroke="none" />
  </>,
)

export const StoryboardIcon = createProductIcon(
  'StoryboardIcon',
  <>
    <path d="M3 4h18v16H3V4Zm0 5h18M9 9v11m6-11v11" />
    <path d="m7 4 3 5m4-5 3 5" />
  </>,
)

export const GroupIcon = createProductIcon(
  'GroupIcon',
  <>
    <path d="M9 3H4a1 1 0 0 0-1 1v5m12-6h5a1 1 0 0 1 1 1v5M3 15v5a1 1 0 0 0 1 1h5m6 0h5a1 1 0 0 0 1-1v-5" />
    <path d="M7 7h6v6H7zM13 13h4v4h-4z" />
  </>,
)

export const ModelIcon = createProductIcon(
  'ModelIcon',
  <>
    <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />
  </>,
)

export const SkillIcon = createProductIcon(
  'SkillIcon',
  <>
    <path d="M4 3h6v7H3V4a1 1 0 0 1 1-1Zm10 11h7v6a1 1 0 0 1-1 1h-6v-7ZM3 15h6v6H3z" />
    <path data-sidebar-part="skill-diamond" d="m17.5 2 4.5 4.5-4.5 4.5L13 6.5 17.5 2Z" />
  </>,
)
