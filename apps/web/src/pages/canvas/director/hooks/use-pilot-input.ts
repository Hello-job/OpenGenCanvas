import { useEffect, useRef } from 'react'

import type { PilotInput } from '@/types/director'
import { isEditablePilotTarget } from '../utils/pilot-input'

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
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isEditablePilotTarget(event.target)
      )
        return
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
    const startLook = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(event.pointerId)
    }
    const handlePointerMove = (event: PointerEvent) => {
      if (!canvas.hasPointerCapture(event.pointerId)) return
      inputRef.current.lookX += event.movementX
      inputRef.current.lookY += event.movementY
    }
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      inputRef.current.zoom += event.deltaY
    }
    const clearMovement = () => {
      pressed.clear()
      syncMovement()
    }

    const previousTabIndex = canvas.getAttribute('tabindex')
    canvas.setAttribute('tabindex', '0')
    // 从缩略图进入时，原按钮已卸载，将键盘操作交给主视口。
    if (
      document.activeElement === document.body ||
      document.activeElement?.closest('[data-director-stage-header]')
    )
      canvas.focus({ preventScroll: true })
    canvas.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp, true)
    window.addEventListener('blur', clearMovement)
    canvas.addEventListener('blur', clearMovement)
    canvas.addEventListener('pointermove', handlePointerMove)
    canvas.addEventListener('pointerdown', startLook)
    canvas.addEventListener('wheel', handleWheel, { passive: false })

    return () => {
      if (previousTabIndex === null) canvas.removeAttribute('tabindex')
      else canvas.setAttribute('tabindex', previousTabIndex)
      canvas.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp, true)
      window.removeEventListener('blur', clearMovement)
      canvas.removeEventListener('blur', clearMovement)
      canvas.removeEventListener('pointermove', handlePointerMove)
      canvas.removeEventListener('pointerdown', startLook)
      canvas.removeEventListener('wheel', handleWheel)
    }
  }, [active, canvas])

  return inputRef
}
