'use client'

import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { cn } from '@opengencanvas/ui/lib/utils'

import type {
  OrbColorValues,
  OrbDrive,
  OrbParamValues,
  OrbState,
  OrbVariant,
} from '@/components/ui/shadercn/orbs/renderer'
import { createOrbRenderer } from '@/components/ui/shadercn/orbs/renderer'

export type {
  OrbColorDef,
  OrbColorValues,
  OrbDrive,
  OrbParamDef,
  OrbParamValues,
  OrbState,
  OrbUniformStruct,
  OrbVariant,
} from '@/components/ui/shadercn/orbs/renderer'
export { defaultValuesFor, hexToRgb, ORB_STATES } from '@/components/ui/shadercn/orbs/renderer'

export interface ShaderOrbProps {
  variant: OrbVariant
  state?: OrbState
  size?: number
  params?: OrbParamValues
  colors?: OrbColorValues
  statePresets?: Partial<Record<OrbState, Record<string, number>>>
  stateColors?: Partial<Record<OrbState, Record<string, string>>>
  stateVolumes?: Partial<Record<OrbState, { input?: number; output?: number }>>
  volumes?: { input?: number; output?: number }
  paused?: boolean
  pauseOffscreen?: boolean
  maxDpr?: number
  className?: string
  style?: CSSProperties
  ariaLabel?: string
  fallback?: ReactNode
}

/**
 * Mounts one orb renderer on a canvas. Props feed a mutable drive object the frame
 * loop reads, so changing state, params, or colours never rebuilds the pipeline —
 * only `variant` and `maxDpr` do.
 */
export const ShaderOrb = ({
  variant,
  state = 'idle',
  size,
  params,
  colors,
  statePresets,
  stateColors,
  stateVolumes,
  volumes,
  paused = false,
  pauseOffscreen = true,
  maxDpr = 2,
  className,
  style,
  ariaLabel,
  fallback,
}: ShaderOrbProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [paintedKey, setPaintedKey] = useState<string | null>(null)
  const drive = useRef<OrbDrive>({ state })

  useEffect(() => {
    drive.current = {
      state,
      params,
      colors,
      statePresets,
      stateColors,
      stateVolumes,
      volumes,
      paused,
    }
  }, [state, params, colors, statePresets, stateColors, stateVolumes, volumes, paused])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }

    const renderer = createOrbRenderer({
      canvas,
      drive: () => drive.current,
      maxDpr,
      onFirstFrame: () => setPaintedKey(variant.key),
      pauseOffscreen,
      variant,
    })

    const start = async () => {
      try {
        await renderer.ready
      } catch (error: unknown) {
        console.error(`[orbkit] ${variant.key} failed to start:`, error)
      }
    }
    void start()

    return renderer.dispose
  }, [variant, maxDpr, pauseOffscreen])

  return (
    <span
      className={cn('relative block', className)}
      style={{ height: size, width: size, ...style }}
    >
      {paintedKey !== variant.key && fallback}
      <canvas
        aria-label={ariaLabel}
        ref={canvasRef}
        className={cn(
          'block size-full transition-opacity duration-300 motion-reduce:transition-none',
          paintedKey === variant.key ? 'opacity-100' : 'opacity-0',
        )}
      />
    </span>
  )
}

export default ShaderOrb
