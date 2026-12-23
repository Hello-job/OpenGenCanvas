import type { DirectorSceneObject, DirectorVector3 } from '@/types/director'
import { getDirectorCameraForwardTarget } from '@/pages/canvas/director/utils/camera-look-at'

export function isEditablePilotTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)
  )
}

export function isDirectorShortcutTarget(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return false
  const target = event.target
  if (!(target instanceof Element)) return true
  return !target.closest(
    'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="menu"], [role="listbox"], [data-director-chat], [data-agent-panel], [role="alertdialog"]',
  )
}

export function clampPilotDelta(delta: number) {
  return Math.min(Math.max(delta, 0), 0.05)
}

export function getPilotCameraLookAtPatch(
  hasLookInput: boolean,
  position: DirectorVector3,
  rotation: DirectorVector3,
): Partial<Pick<DirectorSceneObject, 'lookAtTargetId' | 'lookAtPosition'>> {
  return hasLookInput
    ? {
        lookAtTargetId: undefined,
        lookAtPosition: getDirectorCameraForwardTarget(position, rotation),
      }
    : {}
}
