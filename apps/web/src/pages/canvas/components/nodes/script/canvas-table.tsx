import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import type { ReactNode } from 'react'
import { Image, Film, Plus } from 'lucide-react'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Select } from '@opengencanvas/ui/components/ui/input'
import {
  changeScript,
  scriptPromptState,
  scriptReferenceFrame,
  scriptCharacterDescription,
} from '@/pages/canvas/editor/script/document'
import type { ScriptDocument, ScriptShot } from '@/types/script'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { MediaAsset } from '@/types/media'
import { scriptFieldClass, scriptRowColors } from '@/constants/canvas/script'
import { activeScriptMediaVersion } from '@/pages/canvas/editor/script/versions'
import { ScriptDialogueCell } from './dialogue-cell'
import { ScriptAssetImageCell } from './asset-image-cell'
import { ScriptTextCell } from './text-cell'
import { cn } from '@opengencanvas/ui/lib/utils'

export function scriptShotOutputs(
  nodes: CanvasNode[],
  sourceId: string,
  shotId: string,
  kind: 'image' | 'video',
) {
  return nodes
    .filter(
      (node) =>
        node.data.group?.scriptSource?.nodeId === sourceId &&
        node.data.group.scriptSource.kind === kind,
    )
    .sort(
      (a, b) =>
        (b.data.group!.scriptSource!.sequence ?? 0) - (a.data.group!.scriptSource!.sequence ?? 0) ||
        b.data.group!.scriptSource!.revision - a.data.group!.scriptSource!.revision,
    )
    .flatMap((group) => {
      const index = group.data.group!.scriptSource!.itemIds.indexOf(shotId)
      const child = nodes.find((n) => n.id === group.data.group!.members[index])
      return child ? [child] : []
    })
}
export function CanvasScriptTable({
  doc,
  nodes,
  sourceId,
  media,
  selectedIds,
  onSelection,
  onChange,
  onAsset,
  onShot,
  onResult,
  view = 'script',
  disabled = false,
  rows = doc.shots,
  hiddenColumns = [],
  getDocument,
}: {
  doc: ScriptDocument
  nodes: CanvasNode[]
  sourceId: string
  media?: MediaAsset[]
  selectedIds?: string[]
  onSelection?: (ids: string[]) => void
  onChange?: (doc: ScriptDocument) => void | boolean
  onAsset?: (id: string) => void
  onShot?: (id: string) => void
  onResult?: (shotId: string, kind: 'image' | 'video') => void
  view?: 'script' | 'creative'
  disabled?: boolean
  rows?: ScriptShot[]
  hiddenColumns?: string[]
  getDocument?: () => ScriptDocument | undefined
}) {
  const rowColors = nodes.find((node) => node.id === sourceId)?.data.scriptView?.rowColors ?? {}
  const roles = Math.max(
    1,
    ...doc.shots.map(
      (s) =>
        s.assetIds.filter((id) => doc.assets.some((a) => a.id === id && a.kind === 'character'))
          .length,
    ),
  )
  const all = rows.length > 0 && rows.every((s) => selectedIds?.includes(s.id))
  const hasSourceTime = doc.shots.some((shot) => shot.sourceStart !== undefined)
  const updateShot = (shot: ScriptShot, patch: Partial<ScriptShot>) => {
    const current = getDocument ? getDocument() : doc
    const currentShot = current?.shots.find((value) => value.id === shot.id)
    if (!current || !currentShot) return false
    if (
      (Object.keys(patch) as (keyof ScriptShot)[]).some(
        (key) =>
          JSON.stringify(currentShot[key]) !== JSON.stringify(shot[key]) &&
          JSON.stringify(currentShot[key]) !== JSON.stringify(patch[key]),
      )
    )
      return false
    const next = { ...currentShot, ...patch }
    const isPrompt = patch.imagePrompt !== undefined || patch.videoPrompt !== undefined
    if (isPrompt) {
      if (patch.imagePrompt !== undefined)
        next.imagePromptState = patch.imagePrompt.trim() ? 'synced' : 'none'
      if (patch.videoPrompt !== undefined)
        next.videoPromptState = patch.videoPrompt.trim() ? 'synced' : 'none'
      next.composed =
        scriptPromptState(next, 'image') === 'synced' &&
        scriptPromptState(next, 'video') === 'synced'
    }
    return onChange?.(
      changeScript(
        current,
        {
          ...current,
          shots: current.shots.map((s) => (s.id === shot.id ? next : s)),
        },
        !isPrompt,
      ),
    )
  }
  const assignRole = (shot: ScriptShot, slot: number, id: string) => {
    const characters = shot.assetIds.filter((key) =>
      doc.assets.some((a) => a.id === key && a.kind === 'character'),
    )
    characters[slot] = id
    const others = shot.assetIds.filter(
      (key) => !doc.assets.some((a) => a.id === key && a.kind === 'character'),
    )
    updateShot(shot, {
      assetIds: [...new Set([...characters.filter(Boolean), ...others])].slice(0, 20),
    })
  }
  const resultCell = (shot: ScriptShot, kind: 'image' | 'video') => {
    const results = scriptShotOutputs(nodes, sourceId, shot.id, kind),
      result = results.find((n) => n.data.result)?.data.result
    return (
      <td className="border-r border-line px-2 py-1.5">
        <button
          type="button"
          aria-label={`镜头 ${doc.shots.indexOf(shot) + 1} ${kind === 'image' ? '图片' : '视频'}版本`}
          className="flex min-h-20 w-full items-center justify-center rounded-[var(--radius-control)] hover:bg-contrast/5 focus-visible:outline focus-visible:outline-contrast/40"
          onClick={() => onResult?.(shot.id, kind)}
        >
          {result ? (
            kind === 'image' ? (
              <CanvasPreviewImage
                asset={result}
                alt={`镜头 ${doc.shots.indexOf(shot) + 1}`}
                className="max-h-24 max-w-full rounded object-contain"
              />
            ) : (
              <Film className="size-3.5" />
            )
          ) : (
            <span className="text-muted-foreground">{results.length ? '待生成' : '—'}</span>
          )}
        </button>
      </td>
    )
  }
  if (view === 'creative')
    return (
      <div className="nodrag nopan nowheel h-full overflow-auto p-3">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {rows.map((shot) => {
            const index = doc.shots.findIndex((s) => s.id === shot.id),
              source = nodes.find((node) => node.id === sourceId),
              image =
                scriptReferenceFrame(shot, nodes, media) ??
                (source
                  ? activeScriptMediaVersion(source, nodes, shot.id, 'image')?.media
                  : undefined)
            return (
              <article
                key={shot.id}
                className="overflow-hidden rounded-lg border border-line bg-surface-dim"
              >
                <button
                  type="button"
                  className="flex aspect-video w-full items-center justify-center bg-admin-surface"
                  aria-label={`镜头 ${index + 1} 详情`}
                  onClick={() => onShot?.(shot.id)}
                >
                  {image ? (
                    <CanvasPreviewImage
                      asset={image}
                      alt={`镜头 ${index + 1}`}
                      className="size-full object-contain"
                    />
                  ) : (
                    <Image className="size-3.5 text-muted-foreground" />
                  )}
                </button>
                <div className="space-y-2 p-3">
                  {onSelection && (
                    <Checkbox
                      label={`镜头 ${index + 1}`}
                      checked={!!selectedIds?.includes(shot.id)}
                      disabled={disabled}
                      onCheckedChange={(checked) =>
                        onSelection(
                          checked
                            ? [...(selectedIds ?? []), shot.id]
                            : (selectedIds ?? []).filter((id) => id !== shot.id),
                        )
                      }
                      className="min-h-8"
                    />
                  )}
                  <p className="flex justify-between text-muted-foreground">
                    <span>镜头 {index + 1}</span>
                    <span>{shot.duration}秒</span>
                  </p>
                  <p className="line-clamp-3 min-h-16">{shot.description || '未填写画面'}</p>
                  <p className="truncate text-muted-foreground">
                    {shot.assetIds
                      .flatMap((id) => {
                        const a = doc.assets.find((a) => a.id === id && a.kind === 'character')
                        return a ? [a.name] : []
                      })
                      .join('、')}
                  </p>
                  <p className="truncate text-muted-foreground">
                    {[shot.shotSize, shot.emotion].filter(Boolean).join(' · ')}
                  </p>
                  <ButtonPlaceholder onClick={() => onShot?.(shot.id)} />
                </div>
              </article>
            )
          })}
        </div>
        {!rows.length && <p className="p-6 text-center text-muted-foreground">没有匹配的镜头</p>}
      </div>
    )
  return (
    <div
      className="nodrag nopan nowheel h-full min-h-0 overflow-auto overscroll-contain rounded-b-xl bg-panel"
      data-canvas-selection-body="primary"
    >
      <table
        aria-label="脚本镜头表"
        className="w-full table-fixed border-collapse text-left text-sm"
        style={{ minWidth: 740 + roles * 400 }}
      >
        <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
          <tr>
            {onSelection && (
              <th className="w-10 border-r border-line px-1 font-normal">
                <Checkbox
                  aria-label="选择全部镜头"
                  checked={all}
                  indeterminate={!all && !!selectedIds?.length}
                  onCheckedChange={(value) => onSelection(value ? rows.map((s) => s.id) : [])}
                  disabled={disabled}
                  className="min-h-8 justify-center"
                />
              </th>
            )}
            <th className="w-14 border-r border-line px-2 py-2 font-normal">镜号</th>
            {hasSourceTime && (
              <th className="w-40 border-r border-line px-2 py-2 font-normal">来源时间（秒）</th>
            )}
            {!hiddenColumns.includes('duration') && (
              <th className="w-20 border-r border-line px-2 py-2 font-normal">时长</th>
            )}
            {!hiddenColumns.includes('description') && (
              <th className="w-64 border-r border-line px-2 py-2 font-normal">画面描述</th>
            )}
            {view === 'script' ? (
              <>
                {!hiddenColumns.includes('characters') &&
                  Array.from({ length: roles }, (_, i) => <RoleHeaders key={i} index={i} />)}
                {(
                  [
                    'referenceFrame',
                    'scene',
                    'prop',
                    'shotSize',
                    'emotion',
                    'lighting',
                    'dialogue',
                    'sound',
                    'bgm',
                    'sfx',
                    'camera',
                    'imagePrompt',
                    'videoPrompt',
                  ] as const
                ).flatMap((key) =>
                  hiddenColumns.includes(key)
                    ? []
                    : [
                        <th key={key} className="w-48 border-r border-line px-2 py-2 font-normal">
                          {
                            {
                              referenceFrame: '参考帧',
                              scene: '场景',
                              prop: '道具',
                              shotSize: '景别',
                              emotion: '情绪',
                              lighting: '光影氛围',
                              dialogue: '对白·旁白',
                              sound: '音效',
                              bgm: '背景音乐',
                              sfx: '拟音',
                              camera: '运镜',
                              imagePrompt: '图片提示词',
                              videoPrompt: '视频提示词',
                            }[key]
                          }
                        </th>,
                      ],
                )}
              </>
            ) : (
              <>
                <th className="w-52 px-2 py-2 font-normal">分镜图片</th>
                <th className="w-52 px-2 py-2 font-normal">视频</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((shot) => {
            const index = doc.shots.findIndex((s) => s.id === shot.id)
            const characters = shot.assetIds.flatMap((id) => {
              const a = doc.assets.find((item) => item.id === id && item.kind === 'character')
              return a ? [a] : []
            })
            return (
              <tr
                key={shot.id}
                className={cn(
                  'border-b border-line align-top hover:bg-contrast/[0.025]',
                  scriptRowColors.find((color) => color.value === rowColors[shot.id])?.row,
                  selectedIds?.includes(shot.id) && 'bg-nav-active',
                )}
              >
                {onSelection && (
                  <td className="border-r border-line px-1 py-2">
                    <Checkbox
                      aria-label={`选择镜头 ${index + 1}`}
                      checked={!!selectedIds?.includes(shot.id)}
                      onCheckedChange={(checked) =>
                        onSelection(
                          checked
                            ? [...(selectedIds ?? []), shot.id]
                            : (selectedIds ?? []).filter((id) => id !== shot.id),
                        )
                      }
                      disabled={disabled}
                      className="min-h-8 justify-center"
                    />
                  </td>
                )}
                <td className="border-r border-line px-2 py-2 text-muted-foreground">
                  <button
                    type="button"
                    className="min-h-8 min-w-8 rounded px-1 tabular-nums hover:bg-contrast/5"
                    aria-label={`编辑镜头 ${index + 1}`}
                    onClick={() => onShot?.(shot.id)}
                  >
                    {index + 1}
                  </button>
                </td>
                {hasSourceTime && (
                  <td
                    className="border-r border-line px-2 py-2"
                    title={nodes.find((node) => node.id === shot.sourceVideoNodeId)?.name}
                  >
                    {shot.sourceStart !== undefined
                      ? `${shot.sourceStart.toFixed(3)}–${shot.sourceEnd!.toFixed(3)}`
                      : '—'}
                  </td>
                )}
                {!hiddenColumns.includes('duration') && (
                  <td className="border-r border-line px-1 py-2">
                    <input
                      type="number"
                      aria-label={`镜头 ${index + 1} 时长（秒）`}
                      min={1}
                      max={60}
                      step={0.1}
                      disabled={disabled}
                      value={shot.duration}
                      className={cn(scriptFieldClass, 'px-1 text-center')}
                      onChange={(e) => {
                        const value = e.currentTarget.valueAsNumber
                        if (Number.isFinite(value) && value >= 1 && value <= 60)
                          updateShot(shot, { duration: value })
                      }}
                    />
                  </td>
                )}
                {!hiddenColumns.includes('description') && (
                  <td className="border-r border-line p-1">
                    <ScriptTextCell
                      label={`镜头 ${index + 1} 画面描述`}
                      rows={4}
                      disabled={disabled}
                      maxLength={4000}
                      assets={doc.assets}
                      onAsset={onAsset}
                      value={shot.description}
                      onCommit={(value) => updateShot(shot, { description: value })}
                    />
                  </td>
                )}
                {view === 'script' ? (
                  <>
                    {!hiddenColumns.includes('characters') &&
                      Array.from({ length: roles }, (_, slot) => {
                        const asset = characters[slot]
                        return (
                          <RoleCells key={slot}>
                            <td className="border-r border-line p-1">
                              <Select
                                aria-label={`镜头 ${index + 1} 角色 ${slot + 1}`}
                                className="h-8 w-full border-0 bg-transparent px-1 py-1 focus-visible:outline-none"
                                disabled={disabled}
                                value={asset?.id ?? ''}
                                onChange={(e) => assignRole(shot, slot, e.target.value)}
                              >
                                <option value="">—</option>
                                {doc.assets
                                  .filter((a) => a.kind === 'character')
                                  .map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.name}
                                    </option>
                                  ))}
                              </Select>
                            </td>
                            <td className="border-r border-line p-1">
                              {asset ? (
                                <ScriptTextCell
                                  label={`镜头 ${index + 1} 角色 ${slot + 1} 描述`}
                                  rows={4}
                                  maxLength={4000}
                                  disabled={disabled}
                                  value={scriptCharacterDescription(shot, asset)}
                                  onCommit={(value) =>
                                    updateShot(shot, {
                                      characterDescriptions: {
                                        ...shot.characterDescriptions,
                                        [asset.id]: value,
                                      },
                                    })
                                  }
                                />
                              ) : (
                                <span className="block p-2 text-center text-muted-foreground">
                                  —
                                </span>
                              )}
                            </td>
                            <td className="border-r border-line p-1">
                              <ScriptAssetImageCell
                                nodeId={sourceId}
                                assetId={asset?.id}
                                shotId={shot.id}
                                disabled={disabled || !asset}
                                label={`镜头 ${index + 1} 角色 ${slot + 1} 参考图`}
                              />
                            </td>
                          </RoleCells>
                        )
                      })}
                    {!hiddenColumns.includes('referenceFrame') && (
                      <td className="border-r border-line p-1">
                        <ScriptAssetImageCell
                          nodeId={sourceId}
                          shotId={shot.id}
                          disabled={disabled}
                          label={`镜头 ${index + 1} 参考帧`}
                        />
                      </td>
                    )}
                    {(['scene', 'prop'] as const)
                      .filter((key) => !hiddenColumns.includes(key))
                      .map((kind) => (
                        <td key={kind} className="border-r border-line px-2 py-1">
                          {shot.assetIds.flatMap((id) => {
                            const a = doc.assets.find(
                              (item) => item.id === id && item.kind === kind,
                            )
                            return a
                              ? [
                                  <button
                                    type="button"
                                    key={a.id}
                                    className="block min-h-8 max-w-full truncate rounded px-1 hover:bg-contrast/5"
                                    onClick={() => onAsset?.(a.id)}
                                  >
                                    {a.name}
                                  </button>,
                                ]
                              : []
                          })}
                          <IconButton
                            aria-label={`镜头 ${index + 1} ${kind === 'scene' ? '场景' : '道具'}引用`}
                            onClick={() => onShot?.(shot.id)}
                            disabled={disabled}
                          >
                            <Plus />
                          </IconButton>
                        </td>
                      ))}
                    {(
                      [
                        'shotSize',
                        'emotion',
                        'lighting',
                        'dialogue',
                        'sound',
                        'bgm',
                        'sfx',
                        'camera',
                        'imagePrompt',
                        'videoPrompt',
                      ] as const
                    )
                      .filter((key) => !hiddenColumns.includes(key))
                      .map((key) => (
                        <td key={key} className="border-r border-line p-1">
                          {key === 'dialogue' ? (
                            <ScriptDialogueCell
                              shot={shot}
                              assets={doc.assets}
                              label={`镜头 ${index + 1} 对白·旁白`}
                              disabled={disabled}
                              onCommit={(patch) => updateShot(shot, patch)}
                            />
                          ) : (
                            <ScriptTextCell
                              label={`镜头 ${index + 1} ${{ shotSize: '景别', emotion: '情绪', lighting: '光影氛围', sound: '音效', bgm: '背景音乐', sfx: '拟音', camera: '运镜', imagePrompt: '图片提示词', videoPrompt: '视频提示词' }[key]}`}
                              rows={4}
                              maxLength={
                                key === 'shotSize'
                                  ? 100
                                  : key === 'imagePrompt' || key === 'videoPrompt'
                                    ? 8000
                                    : 2000
                              }
                              disabled={disabled}
                              value={shot[key] ?? ''}
                              onCommit={(value) => updateShot(shot, { [key]: value })}
                            />
                          )}
                        </td>
                      ))}
                  </>
                ) : (
                  <>
                    {resultCell(shot, 'image')}
                    {resultCell(shot, 'video')}
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
function RoleHeaders({ index }: { index: number }) {
  return (
    <>
      <th className="w-32 border-r border-line px-2 py-2 font-normal">角色{index + 1}</th>
      <th className="w-56 border-r border-line px-2 py-2 font-normal">角色描述{index + 1}</th>
      <th className="w-24 border-r border-line px-2 py-2 font-normal">角色图{index + 1}</th>
    </>
  )
}
function RoleCells({ children }: { children: ReactNode }) {
  return <>{children}</>
}

function ButtonPlaceholder({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-8 rounded px-2 text-muted-foreground hover:bg-contrast/5"
    >
      编辑镜头
    </button>
  )
}
