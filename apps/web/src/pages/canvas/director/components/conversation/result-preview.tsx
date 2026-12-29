import { Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import { Bounds, OrbitControls } from '@react-three/drei'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { DirectorCharacterModel } from '@/pages/canvas/director/components/character/character-model'
import { PanoramaBackground } from '@/pages/canvas/director/components/scene/panorama-background'
import { DirectorPropModel } from '@/pages/canvas/director/components/scene/prop-model'
import { DirectorGeneratedModel } from '@/pages/canvas/director/components/scene/generated-model'
import { DirectorSceneLighting } from '@/pages/canvas/director/components/scene/lighting'
import { PCFShadowMap } from 'three'
import type { DirectorStoredDocument } from '@/types/director'

const ignorePose = () => {}

function Scene({ document }: { document: DirectorStoredDocument }) {
  const { project } = document
  const { scene } = project
  return (
    <Canvas
      shadows={{ type: PCFShadowMap }}
      camera={{ position: [8, 6, 10], fov: 45 }}
      gl={{ antialias: true }}
    >
      <color attach="background" args={[scene.backgroundColor]} />
      <DirectorSceneLighting />
      <Suspense fallback={null}>
        {scene.panoramaAssetId && (
          <PanoramaBackground
            flat={scene.flatBackground}
            url={`/api/v1/image-assets/${scene.panoramaAssetId}`}
            radius={scene.panoramaRadius}
            rotation={scene.panoramaRotation}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        <Bounds fit clip observe margin={1.4}>
          <group position={scene.position} rotation={scene.rotation} scale={scene.scale}>
            {project.objects
              .filter((item) => item.kind !== 'camera' && item.visible !== false)
              .map((item) => (
                <group
                  key={item.id}
                  position={item.position}
                  rotation={item.rotation}
                  scale={item.scale}
                >
                  {item.kind === 'character' ? (
                    <DirectorCharacterModel
                      actionId={item.characterActionId}
                      bodyType={item.characterBodyType}
                      color={item.color ?? '#4c83cf'}
                      modelId={item.characterModelId}
                      onPoseControlsChange={ignorePose}
                      poseControls={item.characterPoseControls}
                      poseEditing={false}
                      poseId={item.characterPoseId}
                    />
                  ) : item.kind === 'model' ? (
                    <DirectorGeneratedModel object={item} />
                  ) : (
                    <DirectorPropModel
                      color={item.color ?? '#8b8175'}
                      modelId={item.propModelId}
                      legacy={item.propModelVersion !== 2}
                    />
                  )}
                </group>
              ))}
          </group>
        </Bounds>
      </Suspense>
      {scene.gridVisible && <gridHelper args={[40, 40, '#344555', '#23313d']} />}
      {scene.groundVisible && (
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
          <planeGeometry args={[100, 100]} />
          <meshStandardMaterial color="#181b20" />
        </mesh>
      )}
      <OrbitControls makeDefault />
    </Canvas>
  )
}

export default function ResultPreview({
  current,
  candidate,
  busy,
  onClose,
  onApply,
}: {
  current: DirectorStoredDocument
  candidate: DirectorStoredDocument
  busy: boolean
  onClose: () => void
  onApply: () => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1500] bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-[1501] flex max-h-[calc(100dvh-24px)] w-[min(1000px,calc(100vw-24px))] -translate-1/2 flex-col overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-foreground"
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <header className="mb-3 flex items-center justify-between">
            <Dialog.Title>预览场景结果</Dialog.Title>
            <IconButton aria-label="关闭场景预览" disabled={busy} onClick={onClose}>
              <X />
            </IconButton>
          </header>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { label: '当前场景', document: current },
              { label: '生成结果', document: candidate },
            ].map(({ label, document }) => (
              <figure key={label} className="min-w-0">
                <figcaption className="mb-2 text-soft">{label}</figcaption>
                <div
                  role="img"
                  aria-label={label}
                  className="h-[min(320px,32dvh)] overflow-hidden rounded-xl border border-border sm:h-80"
                >
                  <Scene document={document} />
                </div>
              </figure>
            ))}
          </div>
          <footer className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              保留当前
            </Button>
            <Button variant="secondary" disabled={busy} onClick={onApply}>
              应用生成结果
            </Button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
