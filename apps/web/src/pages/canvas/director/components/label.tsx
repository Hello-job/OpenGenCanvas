import { useEffect, useMemo, useRef, Children, isValidElement, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, Vector3, type Sprite } from 'three'
import type { DirectorVector3 } from '@/types/director'
const textOf = (value: ReactNode): string =>
  Children.toArray(value)
    .map((v) =>
      typeof v === 'string' || typeof v === 'number'
        ? String(v)
        : isValidElement<{ children?: ReactNode }>(v)
          ? textOf(v.props.children)
          : '',
    )
    .join('')
// Canvas labels avoid nested DOM roots inside the Three renderer and release their textures.
export function DirectorLabel({
  position,
  children,
}: {
  position: DirectorVector3
  children: ReactNode
  center?: boolean
}) {
  const ref = useRef<Sprite>(null)
  const parentScale = useMemo(() => new Vector3(1, 1, 1), [])
  const text = textOf(children).slice(0, 200)
  const label = useMemo(() => {
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d')!
    ctx.font = '28px sans-serif'
    canvas.width = Math.ceil(ctx.measureText(text).width) + 24
    canvas.height = 48
    ctx.shadowColor = 'rgba(0, 0, 0, .85)'
    ctx.shadowBlur = 4
    ctx.font = '28px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#eeeeee'
    ctx.fillText(text, canvas.width / 2, 24)
    return { texture: new CanvasTexture(canvas), width: canvas.width / 2, height: 24 }
  }, [text])
  useEffect(() => () => label.texture.dispose(), [label])
  useFrame(({ size, camera }) => {
    if (ref.current) {
      const height = Math.max(1, size.height),
        projection = camera.projectionMatrix.elements[5]
      const scale = Math.min(1, Math.max(0.4, height / 320))
      ref.current.parent?.getWorldScale(parentScale)
      ref.current.scale.set(
        (2 * label.width * scale) /
          (height * projection * Math.max(0.0001, Math.abs(parentScale.x))),
        (2 * label.height * scale) /
          (height * projection * Math.max(0.0001, Math.abs(parentScale.y))),
        1,
      )
    }
  })
  return (
    <sprite ref={ref} position={position}>
      <spriteMaterial map={label.texture} sizeAttenuation={false} depthTest={false} transparent />
    </sprite>
  )
}
