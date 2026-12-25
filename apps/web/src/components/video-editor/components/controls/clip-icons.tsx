import type { SVGProps } from 'react'
type IconGraphicProps = SVGProps<SVGSVGElement>
function IconBase(props: IconGraphicProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      aria-hidden
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      {...props}
    />
  )
}
export function ClipSplitIcon(props: IconGraphicProps) {
  return (
    <IconBase strokeLinecap="square" strokeLinejoin="miter" {...props}>
      <path d="M3 2h6v20H3" />
      <path d="M21 2h-6v20h6" />
    </IconBase>
  )
}
export function ClipTrimAfterIcon(props: IconGraphicProps) {
  return (
    <IconBase strokeLinecap="square" strokeLinejoin="miter" {...props}>
      <path d="M3 2h6v20H3" />
      <path d="M21 2h-6v20h6" strokeDasharray="1 2" strokeLinecap="butt" />
    </IconBase>
  )
}
export function ClipTrimBeforeIcon(props: IconGraphicProps) {
  return (
    <IconBase strokeLinecap="square" strokeLinejoin="miter" {...props}>
      <path d="M3 2h6v20H3" strokeDasharray="1 2" strokeLinecap="butt" />
      <path d="M21 2h-6v20h6" />
    </IconBase>
  )
}
