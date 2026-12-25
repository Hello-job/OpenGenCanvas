import { SRGBColorSpace, type Camera, type Texture, type WebGLRenderer } from 'three'
// These are imperative Three.js resources owned by the renderer, outside React's immutable model.
export function rendererFov(camera: Camera, value: number) {
  if ('fov' in camera) (camera as Camera & { fov: number }).fov = value
}
export function rendererTexture(texture: Texture) {
  texture.colorSpace = SRGBColorSpace
}
export function rendererCursor(renderer: WebGLRenderer, cursor: string) {
  renderer.domElement.style.cursor = cursor
}
export function rendererZoom(camera: Camera & { zoom: number }, value: number) {
  camera.zoom = value
}
