import { useEffect, useRef, useState } from 'react'
import { renderElementThumbnail, type LoadEditorImage } from '../fabric/render-document'
import type { EditorElement } from '../document/types'

export function useLayerThumbnails(
  elements: EditorElement[],
  background: string,
  loadImage: LoadEditorImage,
) {
  const cache = useRef(new WeakMap<EditorElement, { background: string; url: string }>())
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({})
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const next: Record<string, string> = {}
      for (const el of elements) {
        const cached = cache.current.get(el)
        if (cached?.background === background) {
          next[el.id] = cached.url
          continue
        }
        const url = await renderElementThumbnail(el, background, loadImage).catch(() => '')
        if (cancelled) return
        if (url) {
          cache.current.set(el, { background, url })
          next[el.id] = url
        }
      }
      setThumbnails(next)
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [elements, background, loadImage])
  return thumbnails
}
