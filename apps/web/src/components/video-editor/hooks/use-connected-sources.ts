import { useEffect, useRef, useState } from 'react'
import type { MediaPlacement } from '../utils/media-placement'
import type { VideoEditorSource, VideoEditDocument } from '../types'

export function sourceKey(id: string, url: string) {
  return JSON.stringify([id, url])
}

export function rememberedSources(doc: VideoEditDocument) {
  return [
    ...new Set([
      ...(doc.importedSources ?? []),
      ...doc.clips.flatMap((clip) =>
        clip.kind === 'text' ? [] : [sourceKey(clip.source.id, clip.source.url)],
      ),
    ]),
  ]
}

export function useConnectedSources({
  doc,
  sources,
  autoImport,
  disabled,
  addSource,
}: {
  doc: VideoEditDocument
  sources: VideoEditorSource[]
  autoImport: boolean | ((source: VideoEditorSource) => boolean)
  disabled: boolean
  addSource: (id: string, target?: MediaPlacement) => Promise<void>
}) {
  // 连线会先刷新素材列表。等对应素材就绪再消费落点，避免自动导入先追加一次。
  const [pending, setPending] = useState<Map<string, MediaPlacement>>(() => new Map())
  const attempted = useRef(new Set(rememberedSources(doc)))
  useEffect(() => {
    const remembered = new Set(rememberedSources(doc))
    const connected = new Set(sources.map((source) => sourceKey(source.id, source.url)))
    for (const key of attempted.current)
      if (!connected.has(key) && !remembered.has(key)) attempted.current.delete(key)
    for (const key of remembered) attempted.current.add(key)
    if (disabled) return
    const source =
      sources.find((item) => pending.has(item.id)) ??
      sources.find(
        (item) =>
          (typeof autoImport === 'function' ? autoImport(item) : autoImport) &&
          item.url &&
          !remembered.has(sourceKey(item.id, item.url)) &&
          !attempted.current.has(sourceKey(item.id, item.url)),
      )
    if (!source?.url) return
    // Defer until effect setup settles so StrictMode cleanup cannot consume an import.
    let cancelled = false
    const key = sourceKey(source.id, source.url)
    queueMicrotask(() => {
      if (cancelled) return
      attempted.current.add(key)
      const target = pending.get(source.id)
      if (target)
        setPending((current) => {
          const next = new Map(current)
          next.delete(source.id)
          return next
        })
      void addSource(source.id, target)
    })
    return () => {
      cancelled = true
    }
  }, [doc, sources, disabled, autoImport, addSource, pending])
  return (id: string, target: MediaPlacement) =>
    setPending((current) => new Map(current).set(id, target))
}
