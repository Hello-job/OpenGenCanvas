import { useState, useCallback } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { ImageToolReuse } from '@opengencanvas/client/types/image-tool'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { StudioImageControls } from '@/pages/creative-studios'
import { CatalogBackLink } from '@/pages/tools/catalog'
import {
  type EditRegion,
  type RegionTool,
  readEditRegions,
  regionPrompt,
} from '@/lib/image-tool/edit-regions'
import { RegionToolbar } from './region-toolbar'
import { ImageRegionSurface } from './image-region-surface'

export function ImageRegionEditor({
  initial,
  onAccepted,
  restored,
  title,
  userId,
  scopeId,
  writable,
  onBusy,
  onReplace,
}: {
  restored?: ImageToolReuse
  onAccepted: (id: string) => void
  initial: ImageAsset
  title: string
  userId: string
  scopeId: string
  writable: boolean
  onBusy: (value: boolean) => void
  onReplace: () => void
}) {
  const [asset, setAsset] = useState(initial)
  const [states, setStates] = useState<EditRegion[][]>(() => [
    restored ? readEditRegions(restored.task.userPrompt ?? restored.task.prompt) : [],
  ])
  const [step, setStep] = useState(0)
  const regions = states[step]
  const [tool, setTool] = useState<RegionTool>('mark')
  const [zoom, setZoom] = useState(100)
  function setRegions(next: EditRegion[]) {
    const past = states.slice(Math.max(0, step - 49), step + 1)
    setStates([...past, next])
    setStep(past.length)
  }
  function remove(index: number) {
    setRegions(regions.filter((_, i) => i !== index))
    setSelected(Math.max(0, Math.min(selected, regions.length - 2)))
  }
  function reset(next: EditRegion[]) {
    setStates([next])
    setStep(0)
    setSelected(0)
  }
  const [selected, setSelected] = useState(0)
  const [busy, setBusy] = useState(false)
  const reportBusy = useCallback(
    (v: boolean) => {
      setBusy(v)
      onBusy(v)
    },
    [onBusy],
  )
  const [settingsDirty, setSettingsDirty] = useState(false)
  const [savedRegions, setSavedRegions] = useState(() => JSON.stringify(states[0]))
  const currentRegions = JSON.stringify(regions)
  const dirty = currentRegions !== savedRegions || settingsDirty
  const accepted = useCallback(
    (id: string) => {
      setSavedRegions(currentRegions)
      onAccepted(id)
    },
    [currentRegions, onAccepted],
  )
  useBlocker({
    shouldBlockFn: () => busy,
    enableBeforeUnload: busy || dirty,
  })
  const locked = busy || !writable
  function add(box: EditRegion) {
    if (locked) return
    setSelected(regions.length)
    setRegions([...regions, { ...box, instruction: '' }])
  }
  function restore(prompt: string) {
    reset(readEditRegions(prompt))
    setSelected(0)
  }
  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-2 px-3 md:px-5">
        <CatalogBackLink scopeId={scopeId} fallback="图片" />
        <h1 className="font-semibold">{title}</h1>
        <Button variant="ghost" disabled={locked} className="ml-auto" onClick={onReplace}>
          更换素材
        </Button>
      </header>
      <main className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-y-auto px-3 pb-3 md:px-6 md:pb-6">
        <RegionToolbar
          tool={tool}
          onTool={setTool}
          disabled={locked}
          onUndo={step ? () => setStep(step - 1) : undefined}
          onRedo={step < states.length - 1 ? () => setStep(step + 1) : undefined}
          zoom={zoom}
          onZoom={setZoom}
        />
        <div className="grid min-h-40 flex-1 place-items-center py-3">
          <ImageRegionSurface
            src={asset.url}
            tool={tool}
            zoom={zoom}
            onRemove={remove}
            regions={regions}
            selected={selected}
            disabled={locked}
            onAdd={add}
            onMove={(box) =>
              setRegions(regions.map((r, i) => (i === selected ? { ...r, ...box } : r)))
            }
          />
        </div>
        <div className="mx-auto grid w-full max-w-[800px] shrink-0 gap-3 rounded-3xl border border-line bg-card p-3">
          <div className="max-h-[24dvh] space-y-2 overflow-y-auto">
            {regions.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <label
                  htmlFor={'region-' + i}
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary"
                >
                  {i + 1}
                </label>
                <textarea
                  id={'region-' + i}
                  aria-label={`标记 ${i + 1} 修改要求`}
                  placeholder="描述此处的修改要求"
                  rows={1}
                  disabled={locked}
                  value={r.instruction}
                  onFocus={() => setSelected(i)}
                  onChange={(e) =>
                    setRegions(
                      regions.map((item, j) =>
                        j === i ? { ...item, instruction: e.target.value } : item,
                      ),
                    )
                  }
                  className="min-h-9 min-w-0 flex-1 resize-y rounded-lg bg-field px-2 py-1.5"
                />
                <IconButton
                  disabled={locked}
                  aria-label={`移除标记 ${i + 1}`}
                  onClick={() => {
                    remove(i)
                  }}
                >
                  <X />
                </IconButton>
              </div>
            ))}
            {!regions.length && (
              <Button
                disabled={locked}
                variant="secondary"
                onClick={() => add({ x: 42, y: 42, width: 16, height: 16, instruction: '' })}
              >
                添加标记
              </Button>
            )}
          </div>
          <StudioImageControls
            userId={userId}
            scopeId={scopeId}
            restoredEdit={restored}
            onAccepted={accepted}
            smartEdit
            workbench
            sidebar
            images={[asset]}
            writable={writable}
            prompt={regionPrompt(regions)}
            locked={locked}
            onBusy={reportBusy}
            onSettingsDirty={setSettingsDirty}
            onReuse={(v) => {
              if (v.references[0]) setAsset(v.references[0])
              restore(v.task.userPrompt ?? v.task.prompt)
            }}
            onPrompt={restore}
            onReference={(v) => {
              setAsset(v)
              reset([])
              setSelected(0)
            }}
          >
            {(submit, params) => (
              <div className="flex flex-wrap items-center gap-1">
                {params}
                <div className="ml-auto">{submit}</div>
              </div>
            )}
          </StudioImageControls>
        </div>
      </main>
    </>
  )
}
