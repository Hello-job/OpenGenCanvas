import { type MotionValue, useTransform } from 'motion/react'

// Shared Beui Select unfold: reveal from the trigger edge, then separate on the same progress.
export function useMenuSurface(
  progress: MotionValue<number>,
  reduce: boolean,
  side: 'top' | 'bottom' | 'left' | 'right',
  width: number,
  height: number,
  radius: number | 'menu' = 'menu',
) {
  const horizontal = side === 'left' || side === 'right'
  const reverse = side === 'top' || side === 'left'
  const length = horizontal ? width : height
  const ready = length > 0 && !reduce
  const detach = useTransform(progress, [0.4, 1], [0, 1])
  const x = useTransform(detach, (d) => (ready && horizontal ? (reverse ? 8 : -8) * (1 - d) : 0))
  const y = useTransform(detach, (d) => (ready && !horizontal ? (reverse ? 8 : -8) * (1 - d) : 0))
  // Keep the animated corners and clipping mask on the same theme radius as the panel.
  const full = radius === 'menu' ? 'var(--radius-menu)' : `${radius}px`
  const corners = (fraction: number) => {
    if (!ready || fraction === 1) return full
    const near = `calc(${full} * ${fraction})`
    return side === 'top'
      ? `${full} ${full} ${near} ${near}`
      : side === 'bottom'
        ? `${near} ${near} ${full} ${full}`
        : side === 'left'
          ? `${full} ${near} ${near} ${full}`
          : `${near} ${full} ${full} ${near}`
  }
  const borderRadius = useTransform(detach, corners)
  const clipPath = useTransform([progress, detach], ([p, fraction]: number[]) => {
    if (!ready) return 'none'
    const reveal = Math.min(1, Math.max(0, p))
    if (reveal === 1) return 'none'
    const hidden = Math.max(0, (length - 8) * (1 - reveal))
    const inset =
      side === 'top'
        ? `${hidden}px 0 0 0`
        : side === 'bottom'
          ? `0 0 ${hidden}px 0`
          : side === 'left'
            ? `0 0 0 ${hidden}px`
            : `0 ${hidden}px 0 0`
    return `inset(${inset} round ${corners(fraction)})`
  })
  const opacity = useTransform(progress, reduce ? [0, 1] : [0, 0.12], [0, 1])
  return { x, y, borderRadius, clipPath, opacity }
}
