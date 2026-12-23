import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react'
import type { MediaAsset } from '@/types/media'
import { useOnViewportChange, type Viewport } from '@xyflow/react'

const SettledZoom = createContext(1)
const previewEdges = [200, 400, 800, 1600] as const

export function CanvasPreviewViewport({
  children,
  initialZoom,
}: {
  children: ReactNode
  initialZoom: number
}) {
  const [zoom, setZoom] = useState(initialZoom)
  useOnViewportChange({ onEnd: useCallback((viewport: Viewport) => setZoom(viewport.zoom), []) })
  return <SettledZoom.Provider value={zoom}>{children}</SettledZoom.Provider>
}

export function CanvasPreviewImage({
  asset,
  src = asset?.url,
  alt,
  onError,
  ...props
}: ComponentPropsWithoutRef<'img'> & {
  asset?: Pick<MediaAsset, 'url' | 'contentType' | 'width' | 'height'>
}) {
  const image = useRef<HTMLImageElement>(null)
  const zoom = useContext(SettledZoom)
  const [edge, setEdge] = useState<number>()
  const [failed, setFailed] = useState<string>()
  const originalEdge = Math.max(asset?.width ?? 0, asset?.height ?? 0)
  const eligible =
    asset?.contentType !== 'image/gif' &&
    asset?.contentType !== 'image/svg+xml' &&
    Boolean(src && /^\/api\/v1\/image-assets\/[\w-]+$/.test(src))
  useLayoutEffect(() => {
    const el = image.current
    if (!eligible || !el) return
    const measure = () => {
      // Screen bounds include Flow's transform and also work inside unscaled toolbar portals.
      const rect = el.getBoundingClientRect()
      const box = rect.width && rect.height ? rect : el.parentElement?.getBoundingClientRect()
      if (!box || (!box.width && !box.height)) {
        if (typeof ResizeObserver === 'undefined') setEdge(previewEdges[0])
        return
      }
      const pixels = Math.max(box.width, box.height) * (window.devicePixelRatio || 1)
      setEdge(
        previewEdges.find((size) => size >= Math.min(pixels, originalEdge || Infinity)) ?? 1600,
      )
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [eligible, originalEdge, zoom])
  const preview = eligible && failed !== src
  return (
    <img
      width={asset?.width}
      height={asset?.height}
      {...props}
      ref={image}
      alt={alt}
      loading={props.loading ?? 'lazy'}
      decoding="async"
      src={preview ? (edge ? src + '?preview=' + edge : undefined) : src}
      onError={(event) => {
        if (preview && edge) setFailed(src)
        else onError?.(event)
      }}
    />
  )
}
