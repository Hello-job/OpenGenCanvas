import * as THREE from 'three'
import {
  DEFAULT_PANORAMA_VIEW,
  PANORAMA_PITCH_LIMITS,
  type PanoramaView,
  type PanoramaCaptureView,
  verticalPanoramaFov,
} from './panorama-view'
import { createPanoramaMaterial } from './panorama-material'

export type PanoramaController = {
  reset: () => void
  capture: (view?: PanoramaCaptureView) => Promise<Blob>
  getView: () => PanoramaView
  setView: (view: PanoramaView) => void
  dispose: () => void
}

function toBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('全景截图为空'))
    }, 'image/png')
  })
}

export function createPanoramaRenderer(
  host: HTMLDivElement,
  url: string,
  onReady: () => void,
  onError: () => void,
  allowWheelZoom = true,
  initialView = DEFAULT_PANORAMA_VIEW,
  onViewChange?: (view: PanoramaView) => void,
): PanoramaController {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(initialView.fov, 1, 0.1, 1100)
  const geometry = new THREE.SphereGeometry(500, 64, 40)
  // 从球体内部查看，同时保持全景文字和场景的左右方向。
  geometry.scale(-1, 1, 1)
  const material = createPanoramaMaterial()
  scene.add(new THREE.Mesh(geometry, material))
  const canvas = renderer.domElement
  canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;cursor:grab'
  host.appendChild(canvas)
  let disposed = false
  let ready = false
  let lon = initialView.yaw
  let lat = initialView.pitch
  let viewFrame = 0
  const getView = (): PanoramaView => ({
    yaw: ((lon % 360) + 360) % 360,
    pitch: lat,
    fov: camera.fov,
    aspect: camera.aspect,
  })
  let pointer: { id: number; x: number; y: number } | null = null
  const render = (publish = true) => {
    if (disposed || !ready) return
    lat = THREE.MathUtils.clamp(lat, PANORAMA_PITCH_LIMITS.min, PANORAMA_PITCH_LIMITS.max)
    const phi = THREE.MathUtils.degToRad(90 - lat)
    const theta = THREE.MathUtils.degToRad(lon)
    camera.lookAt(
      500 * Math.sin(phi) * Math.cos(theta),
      500 * Math.cos(phi),
      500 * Math.sin(phi) * Math.sin(theta),
    )
    renderer.render(scene, camera)
    if (publish && onViewChange && !viewFrame) {
      viewFrame = requestAnimationFrame(() => {
        viewFrame = 0
        if (!disposed) onViewChange(getView())
      })
    }
  }
  const resize = () => {
    if (disposed) return
    const width = Math.max(1, host.clientWidth)
    const height = Math.max(1, host.clientHeight)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    render()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  const timeout = window.setTimeout(onError, 30000)
  const texture = new THREE.TextureLoader().setCrossOrigin('anonymous').load(
    url,
    (loaded) => {
      window.clearTimeout(timeout)
      if (disposed) {
        loaded.dispose()
        return
      }
      loaded.colorSpace = THREE.SRGBColorSpace
      // 经度首尾相接，让边界采样跨越全景接缝；纬度两极仍保持边缘像素。
      loaded.wrapS = THREE.RepeatWrapping
      loaded.wrapT = THREE.ClampToEdgeWrapping
      material.map = loaded
      material.needsUpdate = true
      ready = true
      render()
      onReady()
    },
    undefined,
    () => {
      window.clearTimeout(timeout)
      if (!disposed) onError()
    },
  )
  const pointerDown = (event: PointerEvent) => {
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }
    canvas.setPointerCapture(event.pointerId)
    host.focus({ preventScroll: true })
  }
  const pointerMove = (event: PointerEvent) => {
    if (!pointer || pointer.id !== event.pointerId) return
    lon -= (event.clientX - pointer.x) * 0.18
    lat += (event.clientY - pointer.y) * 0.18
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }
    render()
  }
  const pointerUp = (event: PointerEvent) => {
    pointer = null
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
  }
  const wheel = (event: WheelEvent) => {
    event.preventDefault()
    camera.fov = THREE.MathUtils.clamp(camera.fov + event.deltaY * 0.05, 35, 100)
    camera.updateProjectionMatrix()
    render()
  }
  const keyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowLeft':
        lon -= 5
        break
      case 'ArrowRight':
        lon += 5
        break
      case 'ArrowUp':
        lat += 5
        break
      case 'ArrowDown':
        lat -= 5
        break
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
    render()
  }
  const contextLost = (event: Event) => {
    event.preventDefault()
    onError()
  }
  canvas.addEventListener('pointerdown', pointerDown)
  canvas.addEventListener('pointermove', pointerMove)
  canvas.addEventListener('pointerup', pointerUp)
  canvas.addEventListener('pointercancel', pointerUp)
  if (allowWheelZoom) canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('webglcontextlost', contextLost)
  host.addEventListener('keydown', keyDown)
  return {
    reset() {
      lon = DEFAULT_PANORAMA_VIEW.yaw
      lat = DEFAULT_PANORAMA_VIEW.pitch
      camera.fov = DEFAULT_PANORAMA_VIEW.fov
      camera.updateProjectionMatrix()
      render()
    },
    getView,
    setView(view) {
      lon = view.yaw
      lat = view.pitch
      camera.fov = THREE.MathUtils.clamp(view.fov, 35, 100)
      camera.updateProjectionMatrix()
      render()
    },
    capture(view) {
      if (!ready || disposed) return Promise.reject(new Error('全景尚未就绪'))
      const previous = { lon, lat, fov: camera.fov, aspect: camera.aspect }
      try {
        if (view) {
          lon = view.yaw
          lat = view.pitch
          camera.fov = verticalPanoramaFov(view.horizontalFov, camera.aspect)
          camera.updateProjectionMatrix()
        }
        render(false)
        // toBlob 在调用时获取像素快照，立刻恢复交互视角，编码与上传不占用查看器。
        return toBlob(canvas)
      } finally {
        lon = previous.lon
        lat = previous.lat
        camera.fov = previous.fov
        camera.aspect = previous.aspect
        camera.updateProjectionMatrix()
        render()
      }
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(viewFrame)
      window.clearTimeout(timeout)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', pointerDown)
      canvas.removeEventListener('pointermove', pointerMove)
      canvas.removeEventListener('pointerup', pointerUp)
      canvas.removeEventListener('pointercancel', pointerUp)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('webglcontextlost', contextLost)
      host.removeEventListener('keydown', keyDown)
      geometry.dispose()
      material.dispose()
      texture.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
