import { useEffect, useRef } from 'react'

import type { PilotInput } from '@/types/director'
import { isEditablePilotTarget } from '@/pages/canvas/director/utils/pilot-input'

const PILOT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'])

export function usePilotInput(active: boolean, canvas: HTMLCanvasElement | null) {
  const inputRef = useRef<PilotInput>({
    moveX: 0,
    moveY: 0,
    lookX: 0,
    lookY: 0,
    vertical: 0,
    zoom: 0,
  })

  useEffect(() => {
    if (!active || !canvas) {
      inputRef.current = {
        moveX: 0,
        moveY: 0,
        lookX: 0,
        lookY: 0,
        vertical: 0,
        zoom: 0,
      }
      return
    }

    const pressed = new Set<string>()
    const syncMovement = () => {
      inputRef.current.moveX = Number(pressed.has('KeyD')) - Number(pressed.has('KeyA'))
      inputRef.current.moveY = Number(pressed.has('KeyW')) - Number(pressed.has('KeyS'))
      inputRef.current.vertical = Number(pressed.has('KeyE')) - Number(pressed.has('KeyQ'))
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditablePilotTarget(event.target)) return
      if (PILOT_KEYS.has(event.code)) {
        event.preventDefault()
        pressed.add(event.code)
        syncMovement()
      }
    }
    const handleKeyUp = (event: KeyboardEvent) => {
      pressed.delete(event.code)
      syncMovement()
    }
    const handleMouseMove = (event: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      inputRef.current.lookX += event.movementX
      inputRef.current.lookY += event.movementY
    }
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      inputRef.current.zoom += event.deltaY
    }
    const requestPointerLock = () => {
      if (document.pointerLockElement !== canvas) {
        void canvas.requestPointerLock()
      }
    }
    const clearMovement = () => {
      pressed.clear()
      syncMovement()
    }

    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('keyup', handleKeyUp, true)
    window.addEventListener('blur', clearMovement)
    window.addEventListener('mousemove', handleMouseMove)
    canvas.addEventListener('click', requestPointerLock)
    canvas.addEventListener('wheel', handleWheel, { passive: false })

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('keyup', handleKeyUp, true)
      window.removeEventListener('blur', clearMovement)
      window.removeEventListener('mousemove', handleMouseMove)
      canvas.removeEventListener('click', requestPointerLock)
      canvas.removeEventListener('wheel', handleWheel)
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock()
      }
    }
  }, [active, canvas])

  return inputRef
}
