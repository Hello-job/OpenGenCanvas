import { motion, useTransform, useReducedMotion, type MotionValue } from 'motion/react'
import type { MediaAsset } from '@/types/media'
import { HistoryMedia } from './history-media'

export function CoverFlowCard({
  asset,
  title,
  index,
  activeIndex,
  position,
  onSelect,
}: {
  asset: MediaAsset
  title: string
  index: number
  activeIndex: number
  position: MotionValue<number>
  onSelect: () => void
}) {
  const reduceMotion = useReducedMotion()
  const offset = useTransform(position, (value) => index - value)
  const x = useTransform(offset, (value) => `${value * 24}%`)
  const rotateY = useTransform(offset, (value) => -38 * Math.max(-1, Math.min(1, value)))
  const scale = useTransform(offset, (value) => Math.max(0.5, 1.1 - Math.abs(value) * 0.18))
  const opacity = useTransform(offset, (value) => Math.max(0, 1 - Math.abs(value) * 0.4))
  const zIndex = useTransform(offset, (value) => Math.round(100 - Math.abs(value) * 10))
  const hidden = Math.abs(index - activeIndex) > 3
  return (
    <motion.div
      className="pointer-events-none absolute flex h-[85%] w-[72%] items-center justify-center"
      style={{
        // Project each card independently. A shared preserve-3d scene lets
        // rotated wide posters intersect the active video's plane.
        transformPerspective: 1000,
        x,
        rotateY: reduceMotion ? 0 : rotateY,
        scale,
        opacity,
        zIndex,
      }}
      inert={hidden}
      aria-hidden={hidden}
    >
      <HistoryMedia
        asset={asset}
        active={activeIndex === index}
        label={title}
        onSelect={onSelect}
      />
    </motion.div>
  )
}
