import {
  Accessibility,
  Bot,
  Shapes,
  Camera,
  Focus,
  Footprints,
  ListTree,
  Search,
  UserRound,
  UsersRound,
  WandSparkles,
  Waypoints,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { canvasMessages } from '@/i18n/messages/canvas'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { DirectorCrowdForm } from '@/pages/canvas/director/components/character/character-crowd-menu-content'
import { DirectorImportedLibrary } from '@/pages/canvas/director/components/scene/imported-library'
import { DirectorSceneTree } from '@/pages/canvas/director/components/scene/scene-tree'
import { BODY_TYPE_OPTIONS } from '@/pages/canvas/director/procedural-character/body-types'
import { directorCharacterActions } from '@/pages/canvas/director/model-library/character-actions'
import {
  directorCharacterPoses,
  directorSelectableCharacterModels,
} from '@/pages/canvas/director/model-library/character-models'
import { DirectorPropAssetMenu } from '../scene/prop-asset-menu'
import { directorCameraPresets } from '@/pages/canvas/director/presets/camera-presets'
import { DIRECTOR_CAMERA_MOTION_PRESETS } from '@/pages/canvas/director/presets/camera-motion-presets'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'

const sections = [
  { title: '对象', icon: ListTree },
  { title: '角色', icon: UserRound },
  { title: '道具', icon: Shapes },
  { title: '镜头', icon: Camera },
  { title: '动作', icon: Accessibility },
] as const
export type DirectorResourceSection = (typeof sections)[number]['title']

function ResourceCatalog({
  section,
  onClose,
  onMotionPrompt,
}: {
  section: Exclude<DirectorResourceSection, '对象'>
  onClose: () => void
  onMotionPrompt: () => void
}) {
  const [query, setQuery] = useState('')
  const [secondary, setSecondary] = useState(false)
  const [crowd, setCrowd] = useState(false)
  const activeObject = session((state) =>
    state.project?.objects.find((object) => object.id === state.selectedObjectId),
  )
  const target = () =>
    activeObject?.kind === 'character' ? activeObject.id : session.getState().addCharacter()
  const choices = catalogChoices()
  const modes = {
    镜头: ['机位', '运镜'],
    动作: ['动作', '静态姿势'],
    角色: ['全部预设', '我的'],
    道具: [canvasMessages.directorDesk.preset, canvasMessages.directorDesk.personal],
  }[section]

  function catalogChoices() {
    switch (section) {
      case '角色':
        return [
          ...BODY_TYPE_OPTIONS.map(({ label, bodyType }) => ({
            label,
            icon: UserRound,
            thumb: 'body-' + bodyType,
            action: () => session.getState().addCharacter('ue4-mannequin', bodyType),
          })),
          ...directorSelectableCharacterModels
            .filter((model) => model.id !== 'ue4-mannequin')
            .map((model) => ({
              label: model.label,
              thumb: '',
              icon: Bot,
              action: () => session.getState().addCharacter(model.id),
            })),
          { label: '群众', icon: UsersRound, action: () => setCrowd(true), thumb: '' },
        ]
      case '道具':
        return []
      case '镜头':
        if (secondary)
          return DIRECTOR_CAMERA_MOTION_PRESETS.map(({ id, label }) => ({
            label,
            icon: Waypoints,
            thumb: '',
            action: () => {
              session.getState().beginCameraPathDrawing({ presetId: id })
              onClose()
            },
          }))
        return directorCameraPresets.map(({ id, label }) => ({
          label,
          icon: Focus,
          thumb: 'shot-' + id,
          action: () => session.getState().addCamera(id),
        }))
      case '动作':
        if (secondary)
          return directorCharacterPoses.map(({ id, label }) => ({
            label,
            icon: Accessibility,
            thumb: 'pose-' + id,
            action: () => {
              const objectId = target()
              if (objectId)
                session.getState().updateObject(objectId, {
                  characterPoseId: id,
                  characterPoseControls: {},
                  characterActionId: 'none',
                })
            },
          }))
        return directorCharacterActions
          .filter(
            ({ id }) =>
              !activeObject ||
              activeObject.kind !== 'character' ||
              ['ue4-mannequin', 'xbot', 'procedural', 'robot-expressive'].includes(
                activeObject.characterModelId ?? 'ue4-mannequin',
              ) ||
              id === 'none' ||
              id === 'wave-cycle',
          )
          .map(({ id, label }) => ({
            label,
            icon: Footprints,
            thumb: 'action-' + id,
            action: () => {
              const objectId = target()
              if (objectId) session.getState().updateObject(objectId, { characterActionId: id })
            },
          }))
    }
  }
  return (
    <section
      className="flex h-full min-h-0 flex-col gap-3 p-3 [&>header]:shrink-0"
      aria-label={section + '库'}
    >
      <header className="flex items-center justify-between">
        <strong>{section}</strong>
        <Button size="icon" variant="ghost" aria-label={'收起' + section} onClick={onClose}>
          <X />
        </Button>
      </header>
      {crowd ? (
        <DirectorCrowdForm onCancel={() => setCrowd(false)} onAdded={() => setCrowd(false)} />
      ) : (
        <>
          <div className="flex rounded-lg bg-inset p-1">
            {modes.map((name, index) => (
              <Button
                key={name}
                variant="ghost"
                size="sm"
                className="flex-1 aria-pressed:bg-accent"
                aria-pressed={secondary === Boolean(index)}
                onClick={() => {
                  setSecondary(Boolean(index))
                  setQuery('')
                }}
              >
                {name}
              </Button>
            ))}
          </div>
          {secondary && (section === '角色' || section === '道具') ? (
            <DirectorImportedLibrary key={section} kind={section} onClose={onClose} />
          ) : section === '道具' ? (
            <DirectorPropAssetMenu onClose={onClose} />
          ) : (
            <>
              <label className="relative">
                <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  className="h-8 pl-8"
                  aria-label={'搜索' + section}
                  placeholder={'搜索' + section}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <div className="grid grid-cols-3 content-start gap-1.5 overflow-y-auto">
                {choices
                  .filter((item) => item.label.includes(query.trim()))
                  .map(({ label, icon: Icon, action, thumb }) => (
                    <Button
                      key={label}
                      variant="ghost"
                      title={label}
                      aria-label={label}
                      className="h-auto min-w-0 flex-col gap-1 rounded-lg bg-contrast/4 px-1 py-2"
                      onClick={() => {
                        action()
                        if (section === '角色' && label !== '群众') onClose()
                      }}
                    >
                      {thumb ? (
                        <img
                          src={'/director-assets/previews/' + thumb + '.webp'}
                          alt=""
                          className="h-12 w-full object-contain"
                        />
                      ) : (
                        <Icon className="my-4 size-3.5" />
                      )}
                      <span className="max-w-full truncate">{label}</span>
                    </Button>
                  ))}
              </div>
              {section === '动作' && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onClose()
                    onMotionPrompt()
                  }}
                >
                  <WandSparkles />
                  Agent 生成
                </Button>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}

export function DirectorResourceRail({
  panel,
  setPanel,
  onMotionPrompt,
}: {
  panel: DirectorResourceSection | null
  setPanel: (panel: DirectorResourceSection | null) => void
  onMotionPrompt: () => void
}) {
  return (
    <>
      <nav
        aria-label="左侧导航"
        className="absolute top-1/2 left-2 z-30 flex -translate-y-1/2 flex-col items-center rounded-xl border border-border bg-panel p-1 shadow-panel sm:left-3"
      >
        {sections.map((item) => (
          <div key={item.title} className="flex flex-col items-center">
            {item.title === '角色' && <div className="my-1 h-px w-6 bg-line" />}
            <Button
              size="icon"
              variant="ghost"
              aria-label={item.title}
              title={item.title}
              aria-expanded={panel === item.title}
              className="size-9 text-muted-foreground aria-expanded:bg-accent aria-expanded:text-contrast"
              onClick={() => setPanel(panel === item.title ? null : item.title)}
            >
              <item.icon className="size-4" />
            </Button>
          </div>
        ))}
      </nav>
      {panel && (
        <div
          data-director-resource-panel
          className="absolute top-24 bottom-3 left-14 z-30 flex w-[320px] max-w-[calc(100%-4rem)] flex-col overflow-hidden rounded-2xl border border-border bg-panel shadow-panel sm:left-16 md:top-14"
        >
          {panel === '对象' ? (
            <DirectorSceneTree />
          ) : (
            <ResourceCatalog
              key={panel}
              section={panel}
              onMotionPrompt={onMotionPrompt}
              onClose={() => setPanel(null)}
            />
          )}
        </div>
      )}
    </>
  )
}
