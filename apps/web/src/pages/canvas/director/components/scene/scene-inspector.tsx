import { uploadCanvasMedia } from '@/services/api/media-assets'
import { validateMediaFile } from '@/pages/canvas/editor/media/files'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { useMemo, useState, useContext } from 'react'

import { Input } from '@opengencanvas/ui/components/ui/input'
import { Slider } from '@/pages/canvas/director/components/slider'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import type { DirectorVector3 } from '@/types/director'
import { resolveDirectorPanoramaConnection } from '@/pages/canvas/director/scene/document'
import { useStore } from 'zustand'
import { DirectorConnectedPanoramaCard } from '@/pages/canvas/director/components/conversation/connected-panorama-card'
import { VectorInput } from '@/pages/canvas/director/components/vector-input'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

function toDegrees(value: DirectorVector3): DirectorVector3 {
  return value.map((item) => (item * 180) / Math.PI) as DirectorVector3
}

function toRadians(value: DirectorVector3): DirectorVector3 {
  return value.map((item) => (item * Math.PI) / 180) as DirectorVector3
}

export function DirectorSceneInspector() {
  const project = useDirectorDeskSessionStore((state) => state.project)
  const activeNodeId = useDirectorDeskSessionStore((state) => state.activeNodeId)
  const updateScene = useDirectorDeskSessionStore((state) => state.updateScene)
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const nodes = useStore(editor.document, (state) => state.nodes)
  const edges = useStore(editor.document, (state) => state.edges)
  const removeEdgeById = (id: string) => editor.commands.removeEdges([id])
  const panoramaConnection = useMemo(
    () => (activeNodeId ? resolveDirectorPanoramaConnection(activeNodeId, nodes, edges) : null),
    [activeNodeId, edges, nodes],
  )

  if (!project) return null
  const scene = project.scene
  const selectBackground = async (input: File | string) => {
    if (!activeNodeId || busy || !persistence) return
    const initial = editor.read()
    const target = initial.nodes.find((n) => n.id === activeNodeId)
    if (!target) return
    setError('')
    setBusy(true)
    try {
      if (typeof input !== 'string' && validateMediaFile(input) !== 'image')
        throw new Error('请选择图片')
      const image =
        typeof input === 'string'
          ? input
          : {
              id: crypto.randomUUID(),
              name: '导演台背景',
              schemaVersion: 1 as const,
              type: 'image' as const,
              position: { x: target.position.x - 440, y: target.position.y },
              data: {
                text: '',
                prompt: '',
                result: await uploadCanvasMedia(
                  {
                    ...(await persistence.controller.beforeOperation()),
                    requestId: crypto.randomUUID(),
                    kind: 'image',
                    purpose: 'upload',
                  },
                  input,
                ),
              },
            }
      if (editor.read().hydration !== initial.hydration || !editor.canEditNode(activeNodeId))
        throw new Error('画布已变化')
      const result = editor.commands.directorBackground(activeNodeId, image)
      updateScene({ panoramaUrl: result.url, panoramaAssetId: result.id })
    } catch (e) {
      setError(e instanceof Error ? e.message : '设置背景失败')
    } finally {
      setBusy(false)
    }
  }
  const removePanoramaConnection = () => {
    if (!activeNodeId || !panoramaConnection) return
    removeEdgeById(panoramaConnection.edgeId)
    const canvasState = editor.read()
    const nextConnection = resolveDirectorPanoramaConnection(
      activeNodeId,
      canvasState.nodes,
      canvasState.edges,
    )
    updateScene({ panoramaUrl: nextConnection?.url, panoramaAssetId: nextConnection?.assetId })
  }

  return (
    <>
      <section className="space-y-4 border-b border-border px-4 py-4">
        <fieldset className="block">
          <legend className="mb-2 flex items-center justify-between">
            <span>场景缩放</span>
            <span className="rounded bg-contrast/8 px-2 py-1 text-contrast">
              {Math.round(scene.scale * 100)}%
            </span>
          </legend>
          <Slider
            aria-label="场景缩放"
            min={25}
            max={300}
            step={1}
            value={[scene.scale * 100]}
            onValueChange={([value]) => updateScene({ scale: value / 100 })}
          />
        </fieldset>
        <fieldset className="block space-y-2">
          <legend>场景平移</legend>
          <VectorInput value={scene.position} onChange={(position) => updateScene({ position })} />
        </fieldset>
        <fieldset className="block space-y-2">
          <legend>场景旋转</legend>
          <VectorInput
            value={toDegrees(scene.rotation)}
            step={1}
            onChange={(rotation) => updateScene({ rotation: toRadians(rotation) })}
          />
        </fieldset>
      </section>
      <section className="space-y-4 border-b border-border px-4 py-4">
        <h3 className="text-sm font-semibold text-contrast">全景背景</h3>
        <p className="text-contrast/42 light:text-muted-foreground">
          {panoramaConnection
            ? '画布图片节点将作为导演台的全景背景'
            : '将图片节点连接到导演台左侧输入口'}
        </p>
        <div className="grid gap-2">
          <select
            className="h-8 rounded-control bg-field"
            aria-label="背景模式"
            value={scene.flatBackground ? 'flat' : 'sphere'}
            onChange={(e) => updateScene({ flatBackground: e.target.value === 'flat' })}
          >
            <option value="sphere">球形全景</option>
            <option value="flat">平面背景</option>
          </select>
          <select
            className="h-8 rounded-control bg-field"
            disabled={busy}
            value=""
            aria-label="选择画布背景"
            onChange={(e) => void selectBackground(e.target.value)}
          >
            <option value="" disabled>
              从画布选择图片
            </option>
            {nodes
              .filter((n) => n.type === 'image' && n.data.result && !n.data.layerComposition)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
          </select>
          <label className="flex h-8 cursor-pointer items-center">
            上传背景图片
            <input
              className="sr-only"
              disabled={busy}
              type="file"
              accept="image/png,image/webp,image/jpeg"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void selectBackground(file)
                e.target.value = ''
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
        </div>
        {panoramaConnection ? (
          <DirectorConnectedPanoramaCard
            label={panoramaConnection.label}
            url={panoramaConnection.previewUrl ?? panoramaConnection.url}
            onRemove={removePanoramaConnection}
          />
        ) : null}
        {!scene.flatBackground && (
          <>
            <fieldset className="block">
              <legend className="mb-2 flex items-center justify-between">
                <span>水平旋转</span>
                <span>{Math.round((scene.panoramaRotation * 180) / Math.PI)}°</span>
              </legend>
              <Slider
                aria-label="全景水平旋转"
                min={-180}
                max={180}
                step={1}
                value={[(scene.panoramaRotation * 180) / Math.PI]}
                onValueChange={([value]) =>
                  updateScene({ panoramaRotation: (value * Math.PI) / 180 })
                }
              />
            </fieldset>
            <fieldset className="block">
              <legend className="mb-2 flex items-center justify-between">
                <span>球形半径</span>
                <span>{Math.round(scene.panoramaRadius)}</span>
              </legend>
              <Slider
                aria-label="全景球形半径"
                min={10}
                max={100}
                step={1}
                value={[scene.panoramaRadius]}
                onValueChange={([panoramaRadius]) => updateScene({ panoramaRadius })}
              />
            </fieldset>
          </>
        )}
        <label className="block space-y-2">
          <span>天空颜色</span>
          <div className="flex gap-2">
            <Input
              type="color"
              aria-label="天空颜色"
              value={scene.backgroundColor}
              className="w-10 p-1"
              onChange={(event) => updateScene({ backgroundColor: event.currentTarget.value })}
            />
            <Input
              aria-label="天空颜色代码"
              value={scene.backgroundColor}
              onChange={(event) => updateScene({ backgroundColor: event.currentTarget.value })}
            />
          </div>
        </label>
      </section>
      <section className="divide-y divide-contrast/8 border-b border-border px-4">
        {[
          ['角色标签', 'labelsVisible'],
          ['网格显示', 'gridVisible'],
          ['机位模型', 'cameraRigsVisible'],
          ['地面', 'groundVisible'],
        ].map(([label, key]) => (
          <label key={key} className="flex items-center justify-between py-3">
            <span>{label}</span>
            <Switch
              checked={Boolean(scene[key as keyof typeof scene])}
              onCheckedChange={(checked) => updateScene({ [key]: checked })}
            />
          </label>
        ))}
      </section>
    </>
  )
}
