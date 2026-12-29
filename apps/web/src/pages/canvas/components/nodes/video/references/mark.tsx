import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MapPin } from 'lucide-react'
import { useStore } from 'zustand'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { referenceIssue } from '@/pages/canvas/editor/prompt'
import { videoInputs } from '@/pages/canvas/editor/video/reference-mode'
import { videoReferences as t } from '@/i18n/messages/video-references'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export type InsertMark = (sourceId: string, value: string) => void
export function ReferenceMark({
  node,
  model,
  insertMark,
  disabled,
}: {
  node: CanvasNode
  model?: ModelTemplate
  insertMark: InsertMark
  disabled: boolean
}) {
  const editor = useCanvasEditor()
  const doc = useStore(editor.document)
  const linked = videoInputs(doc, node.id).filter((n) => n.type === 'image')
  const images = [
    ...linked,
    ...doc.nodes.filter(
      (n) =>
        n.type === 'image' &&
        !linked.includes(n) &&
        (node.data.authoring?.videoMode !== 'frames' || linked.length < 2),
    ),
  ].filter(
    (n) => n.data.result && !n.data.layerComposition && !referenceIssue(doc, node.id, n, model),
  )
  const [id, select] = useState('')
  const source = images.find((i) => i.id === id) ?? images[0]
  if (!source) return <p className="text-soft">{t.empty}</p>
  return (
    <>
      <p className="text-xs text-soft">{t.select}</p>
      <div className="flex gap-2 overflow-x-auto">
        {images.map((image) => (
          <Button
            key={image.id}
            variant="ghost"
            size="sm"
            className="size-12 shrink-0 overflow-hidden rounded-lg border border-transparent p-0 aria-pressed:border-primary"
            aria-pressed={image.id === source.id}
            onClick={() => select(image.id)}
          >
            <img
              className="size-full object-cover"
              loading="lazy"
              alt={image.name}
              src={image.data.result?.url}
            />
          </Button>
        ))}
      </div>
      <PointPicker
        key={source.id + source.data.result?.id}
        source={source}
        disabled={disabled}
        insertMark={insertMark}
      />
    </>
  )
}
function PointPicker({
  source,
  insertMark,
  disabled,
}: {
  source: CanvasNode
  insertMark: InsertMark
  disabled: boolean
}) {
  const [point, setPoint] = useState<{ x: number; y: number }>()
  const [name, setName] = useState('')
  const label = point ? t.coordinates(point.x, point.y) : ''
  return (
    <>
      <button
        type="button"
        className="relative mx-auto block w-fit max-w-full cursor-crosshair p-0"
        aria-label={t.mark}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          const pct = (value: number) => Math.min(100, Math.max(0, Math.round(value * 100)))
          setPoint(
            event.detail === 0
              ? { x: 50, y: 50 }
              : {
                  x: pct((event.clientX - box.left) / box.width),
                  y: pct((event.clientY - box.top) / box.height),
                },
          )
        }}
      >
        <img
          draggable={false}
          src={source.data.result?.url}
          alt={source.name}
          className="block h-auto max-h-[46dvh] w-auto max-w-full"
        />
        {point && (
          <MapPin
            aria-hidden
            className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-full fill-black text-white"
            style={{ left: point.x + '%', top: point.y + '%' }}
          />
        )}
      </button>
      <div className="flex items-center gap-2">
        <input
          type="text"
          className="min-w-0 flex-1 rounded-lg border border-border bg-transparent px-2 py-1"
          placeholder={t.object}
          aria-label={t.object}
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <span className="text-xs text-soft">{label}</span>
        <Button
          size="sm"
          disabled={disabled || !point}
          onClick={() => insertMark(source.id, '（' + label + '）' + name.trim() + ' ')}
        >
          {t.insert}
        </Button>
      </div>
    </>
  )
}
