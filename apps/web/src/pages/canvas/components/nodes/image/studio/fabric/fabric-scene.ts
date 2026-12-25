import { ActiveSelection, Canvas, IText, PencilBrush, type FabricObject, Path } from 'fabric'
import type {
  EditorElement,
  EraserStroke,
  PathElement,
  PenDraft,
  ToolType,
} from '../document/types'
import type { EditorImageCache } from '../media/editor-image-cache'
import {
  createFabricLayer,
  readLayerTransform,
  positionEditingText,
  type FabricLayer,
} from './fabric-layer'
import { configureLayerControls } from './fabric-controls'
import { InkGroup } from './ink-group'
import { createEraserPath, createPenPath, pencilStrokePoints } from './fabric-paths'

export interface EditorSceneState {
  elements: EditorElement[]
  selectedIds: string[]
  background: string
  width: number
  height: number
  tool: ToolType
  cropping: boolean
  cursor: string
  brushColor: string
  brushWidth: number
  penDraft: PenDraft | null
  textLabel: string
  onImageError: (retry: () => void) => void
  onSelection: (ids: string[]) => void
  onTransform: (elements: EditorElement[]) => void
  onText: (id: string, value: string) => void
  onStroke: (points: PathElement['points'], color: string, width: number) => void
}

export class FabricEditorScene {
  readonly canvas: Canvas
  private state?: EditorSceneState
  private readonly layers = new Map<string, FabricLayer>()
  private readonly objects = new WeakMap<FabricObject, FabricLayer>()
  private readonly failedImages = new Set<string>()
  private readonly unsubscribeImages: () => void
  private readonly images: EditorImageCache
  private draft?: Path
  private syncing = false

  constructor(element: HTMLCanvasElement, images: EditorImageCache) {
    this.images = images
    this.unsubscribeImages = images.onLoad((url) => {
      this.failedImages.delete(url)
      if (this.usesImage(url)) this.syncLayers()
    })
    window.addEventListener('online', this.retryImages)
    const guide = getComputedStyle(element).getPropertyValue('--color-media-guide').trim()
    const canvas = new Canvas(element, {
      enablePointerEvents: true,
      enableRetinaScaling: false,
      preserveObjectStacking: true,
      renderOnAddRemove: false,
      uniformScaling: false,
      altActionKey: null,
      selectionKey: 'shiftKey',
      targetFindTolerance: 4,
      selectionColor: `color-mix(in srgb, ${guide} 10%, transparent)`,
      selectionBorderColor: guide,
    })
    this.canvas = canvas
    const pencil = new PencilBrush(canvas)
    pencil.decimate = 0
    canvas.freeDrawingBrush = pencil
    canvas.on('before:transform', ({ transform }) => {
      const el = this.objects.get(transform.target)?.element
      const regularStar = el?.type === 'rect' && el.shapeType === 'star'
      canvas.uniformScaling = regularStar
      canvas.uniScaleKey = regularStar ? null : 'shiftKey'
    })

    const select = () => {
      if (this.syncing || !canvas.selection) return
      const active = canvas.getActiveObject()
      if (active instanceof ActiveSelection)
        active.set({ hasControls: false, borderColor: canvas.selectionBorderColor })
      const ids = canvas.getActiveObjects().flatMap((o) => this.objects.get(o)?.element.id ?? [])
      this.state?.onSelection(ids)
    }
    canvas.on('selection:created', select)
    canvas.on('selection:updated', select)
    canvas.on('selection:cleared', select)
    canvas.on('object:modified', ({ target, transform }) => {
      if (!transform) return
      const objects = target instanceof ActiveSelection ? target.getObjects() : [target]
      const changed = objects.flatMap((o) => {
        const layer = this.objects.get(o)
        if (!layer || layer.element.locked) return []
        const next = readLayerTransform(layer)
        return next === layer.element ? [] : [next]
      })
      if (changed.length) this.state?.onTransform(changed)
    })
    canvas.on('path:created', ({ path }) => {
      if (!(path instanceof Path)) return
      canvas.remove(path)
      this.state?.onStroke(pencilStrokePoints(path), String(path.stroke), path.strokeWidth)
      path.dispose()
    })
    canvas.on('mouse:up', ({ target, e, isClick, transform }) => {
      if (
        canvas.selection &&
        isClick &&
        !transform?.corner &&
        !e.shiftKey &&
        (!('button' in e) || e.button === 0) &&
        target instanceof IText &&
        target === canvas.getActiveObject() &&
        !target.isEditing
      ) {
        target.enterEditing(e)
        target.setCursorByClick(e)
      }
    })
    canvas.on('text:changed', ({ target }) => {
      const layer = this.objects.get(target)
      if (layer?.element.type === 'text') positionEditingText(target, layer.element)
    })
    canvas.on('text:editing:entered', ({ target }) => {
      const input = target.hiddenTextarea
      if (!input) return
      input.setAttribute('aria-label', this.state!.textLabel)
      input.addEventListener(
        'blur',
        () => {
          if (target.isEditing) target.exitEditing()
        },
        { once: true },
      )
      input.addEventListener(
        'keydown',
        (event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
            event.preventDefault()
            event.stopImmediatePropagation()
            target.exitEditing()
          }
        },
        true,
      )
    })
    canvas.on('text:editing:exited', ({ target }) => {
      const layer = this.objects.get(target)
      if (layer?.element.type === 'text' && target.text !== layer.element.text) {
        this.state?.onText(layer.element.id, target.text)
      }
    })
  }

  update(next: EditorSceneState) {
    const prev = this.state
    this.state = next
    const canvas = this.canvas
    const select = next.tool === 'selection' && !next.cropping
    canvas.selection = select
    canvas.skipTargetFind = !select
    canvas.isDrawingMode = next.tool === 'freedraw' && !next.cropping
    if (prev?.cursor !== next.cursor) {
      canvas.defaultCursor = canvas.hoverCursor = canvas.freeDrawingCursor = next.cursor
      canvas.upperCanvasEl.style.cursor = next.cursor
    }
    const brush = canvas.freeDrawingBrush!
    brush.color = next.brushColor
    brush.width = next.brushWidth
    if (canvas.width !== next.width || canvas.height !== next.height) {
      canvas.setDimensions({ width: next.width, height: next.height })
    }
    if (prev?.background !== next.background) {
      canvas.backgroundColor = next.background
      canvas.requestRenderAll()
    }
    if (prev?.elements !== next.elements) this.syncLayers()
    else if (
      prev.selectedIds !== next.selectedIds ||
      prev.tool !== next.tool ||
      prev.cropping !== next.cropping
    )
      this.syncSelection()
    if (prev?.penDraft !== next.penDraft) {
      if (this.draft) {
        canvas.remove(this.draft)
        this.draft.dispose()
        this.draft = undefined
      }
      if (next.penDraft) {
        this.draft = createPenPath(next.penDraft)
        this.draft.set({ selectable: false, evented: false })
        canvas.add(this.draft)
      }
      canvas.requestRenderAll()
    }
  }

  private usesImage(url: string) {
    return this.state?.elements.some((el) => el.type === 'image' && el.url === url)
  }

  private load(url: string) {
    void this.images.load(url).catch(() => {
      if (!this.usesImage(url) || this.failedImages.has(url)) return
      this.failedImages.add(url)
      this.state?.onImageError(this.retryImages)
    })
  }

  private retryImages = () => {
    for (const url of this.failedImages) {
      this.failedImages.delete(url)
      if (this.usesImage(url)) this.load(url)
    }
  }

  private syncLayers() {
    const state = this.state!
    const canvas = this.canvas
    this.syncing = true
    const byId = new Map(state.elements.map((el) => [el.id, el]))
    for (const [id, layer] of this.layers) {
      const el = byId.get(id)
      const image = el?.type === 'image' ? this.images.get(el.url) : undefined
      if (layer.element === el && layer.image === image) continue
      if (canvas.getActiveObjects().includes(layer.object)) canvas.discardActiveObject()
      canvas.remove(layer.object)
      layer.object.dispose()
      this.layers.delete(id)
    }
    state.elements.forEach((el, index) => {
      let layer = this.layers.get(el.id)
      if (!layer) {
        const image = el.type === 'image' ? this.images.get(el.url) : undefined
        if (el.type === 'image' && !image) this.load(el.url)
        layer = createFabricLayer(el, image)
        layer.object.set({
          cornerStrokeColor: canvas.selectionBorderColor,
          borderColor: canvas.selectionBorderColor,
        })
        configureLayerControls(layer.object, canvas, el.type === 'rect' && el.shapeType === 'star')
        this.layers.set(el.id, layer)
        this.objects.set(layer.object, layer)
        canvas.insertAt(index, layer.object)
      } else if (canvas.item(index) !== layer.object) {
        canvas.moveObjectTo(layer.object, index)
      }
    })
    this.syncing = false
    this.syncSelection()
    canvas.requestRenderAll()
  }

  private syncSelection() {
    const canvas = this.canvas
    const wanted = canvas.selection
      ? this.state!.selectedIds.flatMap((id) => {
          const layer = this.layers.get(id)
          return layer && !layer.element.locked ? [layer.object] : []
        })
      : []
    const active = canvas.getActiveObjects()
    if (active.length === wanted.length && wanted.every((o) => active.includes(o))) return
    this.syncing = true
    canvas.discardActiveObject()
    if (wanted.length === 1) canvas.setActiveObject(wanted[0])
    else if (wanted.length > 1)
      canvas.setActiveObject(
        new ActiveSelection(wanted, {
          canvas,
          hasControls: false,
          borderColor: canvas.selectionBorderColor,
        }),
      )
    this.syncing = false
    canvas.requestRenderAll()
  }

  editText(id: string) {
    const text = this.layers.get(id)?.object
    if (!(text instanceof IText)) return
    this.canvas.setActiveObject(text)
    text.enterEditing()
    text.setSelectionStart(text.graphemeSplit(text.text).length)
    text.setSelectionEnd(text.selectionStart)
    this.canvas.requestRenderAll()
  }

  hitInk(event: PointerEvent) {
    const { target } = this.canvas.searchPossibleTargets(
      this.canvas.getObjects(),
      this.canvas.getScenePoint(event),
    )
    return target && this.objects.get(target)?.element.id
  }

  beginEraserPreview(id: string, stroke: EraserStroke) {
    const group = this.layers.get(id)?.object
    if (!(group instanceof InkGroup)) return
    const path = createEraserPath(stroke)
    if (path) return group.beginErasing(path)
  }

  dispose() {
    this.state = undefined
    this.unsubscribeImages()
    this.failedImages.clear()
    window.removeEventListener('online', this.retryImages)
    this.canvas.off()
    this.canvas.cancelRequestedRender()
    void this.canvas.dispose()
  }
}
