import * as T from 'three'
import { canvasMessages } from '@/i18n/messages/canvas'
import { imageCrewRoles } from '@/pages/agent/utils/image-crew'
import { createCrew } from './characters'
import { createMovement } from './motion'
import { poseActor } from './pose'
import { createPaintTrail } from './paint-trail'
import type { createPaintTargets } from './targets'

// One small transparent render target for all three articulated characters.
// Only the three tiles move across the editor, even on a large Retina display.
const tile = 192
const span = 4.4
const ground = 0.36

function createScene() {
  const scene = new T.Scene()
  scene.add(new T.HemisphereLight(0xfff9ef, 0xd6abc0, 1.32))
  function light(color: number, intensity: number, x: number, y: number, z: number) {
    const l = new T.DirectionalLight(color, intensity)
    l.position.set(x, y, z)
    scene.add(l)
  }
  light(0xffebd2, 2.14, -4, 7, 4)
  light(0xb6d9ff, 1.12, 4, 3, 1)
  light(0xffdaad, 3.36, 1, 4, -5)
  light(0xfff9ed, 0.48, 0, 0, 5)
  return scene
}

function release(scene: T.Scene) {
  const resources = new Set<{ dispose: () => void }>()
  scene.traverse((object) => {
    if (!(object instanceof T.Mesh)) return
    if (object instanceof T.InstancedMesh) resources.add(object)
    resources.add(object.geometry)
    resources.add(object.material)
    if (object.material.map) resources.add(object.material.map)
  })
  for (const resource of resources) resource.dispose()
}

export function createStage(
  container: HTMLDivElement,
  targets: ReturnType<typeof createPaintTargets>,
  getControls: () => {
    entry: HTMLButtonElement | null
    anchor: HTMLDivElement | null
    gathering: boolean
  },
  onFailure: () => void,
) {
  const surface = document.createElement('canvas')
  const gl = surface.getContext('webgl2', { alpha: true, antialias: true })
  if (!gl) throw new Error('Crew requires WebGL2')
  const renderer = new T.WebGLRenderer({
    canvas: surface,
    context: gl,
    alpha: true,
    antialias: true,
  })
  const scene = createScene()
  const actors = createCrew(scene)
  const trails = actors.map((actor) => createPaintTrail(actor.id))
  const camera = new T.OrthographicCamera(0, span * actors.length, span - ground, -ground, 0.1, 100)
  camera.position.z = 15
  renderer.setSize(tile * actors.length, tile, false)
  const layers = actors.map((actor) => {
    actor.rig.position.x = (actor.id + 0.5) * span
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = tile
    canvas.hidden = true
    canvas.dataset.agentId = imageCrewRoles[actor.id]
    canvas.className = 'absolute top-0 left-0 origin-top-left'
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Crew layer unavailable')
    container.append(canvas)
    return ctx
  })
  const cues = actors.map(() => {
    const cue = document.createElement('span')
    cue.className =
      'absolute top-0 left-0 rounded-[var(--radius-control)] bg-black/75 px-2 py-1 text-sm leading-5 whitespace-nowrap text-white shadow-control'
    cue.hidden = true
    container.append(cue)
    return cue
  })
  const size = () => ({
    width: Math.max(1, container.clientWidth),
    height: Math.max(1, container.clientHeight),
  })
  const movement = createMovement(size())
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0,
    last = 0,
    time = 0,
    active = false,
    disposed = false
  function draw(now: number) {
    frame = 0
    if (document.hidden || disposed) return
    if (last && now - last < 1000 / (active ? 30 : 10) - 1) {
      frame = requestAnimationFrame(draw)
      return
    }
    if (last) time += (now - last) / 1000
    last = now
    try {
      const { entry, anchor, gathering } = getControls()
      const origin = entry?.getBoundingClientRect()
      const row = gathering && anchor?.getBoundingClientRect()
      if (!origin || (gathering && (!row || !row.width))) {
        if (gathering) frame = requestAnimationFrame(draw)
        return
      }
      const bounds = container.getBoundingClientRect()
      const frames = gathering || reduced.matches ? [] : targets.read(bounds)
      const {
        poses,
        active: moving,
        abovePanel,
        greeting,
        clapTime,
      } = movement.sample(time, reduced.matches, frames, {
        entry: { x: origin.left + origin.width / 2 - bounds.left, y: origin.top - bounds.top },
        anchor: row
          ? { x: row.left + row.width / 2 - bounds.left, y: row.bottom - bounds.top - 2 }
          : undefined,
      })
      active = moving
      // The floating panel is portaled at 78. Keep normal canvas work behind it.
      container.style.zIndex = abovePanel ? '79' : '4'
      for (const actor of actors) {
        actor.rig.visible = poses[actor.id].opacity > 0
        if (actor.rig.visible)
          poseActor(actor, poses[actor.id], reduced.matches ? 1 : time, greeting, clapTime)
      }
      if (poses.some((p) => p.opacity)) renderer.render(scene, camera)
      layers.forEach((ctx, id) => {
        const { x, y, unit, paint, opacity } = poses[id]
        trails[id].draw(poses[id], paint ? targets.element(paint.frame.key) : undefined, time)
        ctx.canvas.hidden = !opacity
        const { shot } = poses[id]
        const lead = shot?.ownerRunId
        const cue = cues[id]
        const viewport = shot?.viewport
        cue.hidden =
          !shot ||
          !viewport ||
          viewport.right - viewport.left < 120 ||
          viewport.bottom - viewport.top < 76
        if (shot && viewport && !cue.hidden) {
          if (cue.dataset.crewPhase !== shot.status) {
            cue.dataset.crewPhase = shot.status
            cue.textContent =
              canvasMessages.crew.names[shot.role] +
              ' · ' +
              canvasMessages.crew.activity[shot.status]
          }
          const cx = Math.min(viewport.right - 60, Math.max(viewport.left + 60, x))
          const cy = Math.max(4, y - 2.75 * unit - 34)
          cue.style.transform = `translate3d(calc(${Math.round(cx)}px - 50%),${Math.round(cy)}px,0)`
        }
        if (lead && ctx.canvas.dataset.runId !== lead) ctx.canvas.dataset.runId = lead
        else if (!lead && ctx.canvas.dataset.runId) delete ctx.canvas.dataset.runId
        if (!opacity) return
        ctx.canvas.style.opacity = String(opacity)
        ctx.clearRect(0, 0, tile, tile)
        ctx.drawImage(surface, id * tile, 0, tile, tile, 0, 0, tile, tile)
        ctx.canvas.style.transform = `translate3d(${x - (unit * span) / 2}px,${y - unit * (span - ground)}px,0) scale(${(unit * span) / tile})`
      })
      // A sliver of a node may grow into a paintable surface during pan/zoom
      // without crossing the IntersectionObserver threshold a second time.
      if (gathering || moving || (!reduced.matches && targets.hasVisible()))
        frame = requestAnimationFrame(draw)
    } catch {
      onFailure()
    }
  }
  function redraw() {
    cancelAnimationFrame(frame)
    last = 0
    if (!document.hidden && !disposed) frame = requestAnimationFrame(draw)
  }
  const resize = new ResizeObserver(() => {
    movement.resize(size())
    redraw()
  })
  resize.observe(container)
  document.addEventListener('visibilitychange', redraw)
  reduced.addEventListener('change', redraw)
  surface.addEventListener('webglcontextlost', onFailure)
  redraw()
  return {
    redraw,
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      document.removeEventListener('visibilitychange', redraw)
      reduced.removeEventListener('change', redraw)
      surface.removeEventListener('webglcontextlost', onFailure)
      for (const layer of layers) layer.canvas.remove()
      for (const cue of cues) cue.remove()
      for (const trail of trails) trail.clear()
      release(scene)
      renderer.dispose()
    },
  }
}
