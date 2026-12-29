import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useContext, useLayoutEffect, useState } from 'react'
import { ScriptPromptDraftContext } from '@/pages/canvas/hooks/use-script-prompt-drafts'
import { EditorContext } from '@/pages/canvas/components/context'
import { Plus, Trash2, Check, X } from 'lucide-react'
import { ConfirmationDialog } from '@opengencanvas/ui/components/ui/confirmation-dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input, Select } from '@opengencanvas/ui/components/ui/input'
import { changeScript } from '@/pages/canvas/editor/script/document'
import {
  deleteScriptAsset,
  previewScriptAssetRename,
  renameScriptAsset,
  scriptAssetEditFingerprint,
  scriptAssetReferencingShots,
  type ScriptAssetDeleteMode,
  type ScriptAssetRename,
} from '@/pages/canvas/editor/script/asset-edits'
import type { ScriptDocument, ScriptAsset } from '@/types/script'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { MediaAsset } from '@/types/media'
import { scriptFieldClass } from '@/constants/canvas/script'
import { ScriptAssetImageCell } from './asset-image-cell'

const groups = [
  ['character', '角色'],
  ['scene', '场景'],
  ['prop', '道具'],
] as const

type Change = (doc: ScriptDocument) => boolean | void
export function ScriptAssets({
  doc,
  nodes,
  onChange,
  nodeId,
}: {
  doc: ScriptDocument
  nodeId?: string
  nodes: CanvasNode[]
  media?: MediaAsset[]
  onChange: Change
}) {
  const editor = useContext(EditorContext)
  const readDoc = () => editor?.read().nodes.find((n) => n.id === nodeId)?.data.script ?? doc
  const [deleting, setDeleting] = useState<{
    assetId: string
    fingerprint: string
    count: number
    mode: ScriptAssetDeleteMode
  } | null>(null)
  const [error, setError] = useState('')
  const images = nodes.filter((n) => n.type === 'image' && !n.data.layerComposition)
  const update = (asset: ScriptAsset, patch: Partial<ScriptAsset>) => {
    const current = readDoc(),
      latest = current.assets.find((a) => a.id === asset.id)
    if (!latest) throw new Error('资产已删除')
    if (patch.description !== undefined && latest.description !== asset.description)
      throw new Error('描述已更新，草稿未覆盖新内容')
    return onChange(
      changeScript(current, {
        ...current,
        assets: current.assets.map((a) => (a.id === asset.id ? { ...a, ...patch } : a)),
      }),
    )
  }
  const startDelete = (assetId: string) => {
    setError('')
    const current = readDoc()
    try {
      setDeleting({
        assetId,
        count: scriptAssetReferencingShots(current, assetId).length,
        mode: 'keep_text',
        fingerprint: scriptAssetEditFingerprint(current),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败')
    }
  }
  const deletingAsset = deleting && doc.assets.find((a) => a.id === deleting.assetId)
  return (
    <div className="min-h-0 flex-1 space-y-7 overflow-auto py-3">
      {error && !deleting && <Alert>{error}</Alert>}
      {groups.map(([kind, title]) => (
        <section key={kind} aria-label={title}>
          <div className="mb-3 flex items-center gap-3">
            <h3 className="font-medium">{title}</h3>
            <Button
              variant="ghost"
              size="sm"
              disabled={doc.assets.length >= 100}
              onClick={() =>
                onChange(
                  changeScript(doc, {
                    ...doc,
                    assets: [
                      ...doc.assets,
                      {
                        id: crypto.randomUUID(),
                        kind,
                        name: `${title} ${doc.assets.filter((a) => a.kind === kind).length + 1}`,
                        description: '',
                      },
                    ],
                  }),
                )
              }
            >
              <Plus className="size-3.5" />
              添加{title}
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {doc.assets
              .filter((a) => a.kind === kind)
              .map((asset) => {
                const linked = nodes.find((n) => n.id === asset.imageNodeId && n.type === 'image')
                return (
                  <div key={asset.id} className="flex min-w-0 gap-3 border-t border-line pt-3">
                    {nodeId && (
                      <ScriptAssetImageCell
                        nodeId={nodeId}
                        assetId={asset.id}
                        label={`${asset.name} 参考图`}
                        className="w-24 shrink-0 self-start"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-start gap-1">
                        <AssetNameField asset={asset} readDoc={readDoc} onChange={onChange} />
                        <IconButton
                          aria-label={`删除资产 ${asset.name}`}
                          onClick={() => startDelete(asset.id)}
                        >
                          <Trash2 />
                        </IconButton>
                      </div>
                      <AssetDescription
                        asset={asset}
                        onChange={(description) => update(asset, { description })}
                      />
                      <Select
                        aria-label={`${asset.name} 参考图节点`}
                        className="h-8 w-full px-2 py-1 focus-visible:outline-none"
                        value={asset.imageNodeId && linked ? asset.imageNodeId : ''}
                        onChange={(e) => {
                          const node = images.find((n) => n.id === e.target.value)
                          update(asset, { imageNodeId: node?.id, assetId: node?.data.result?.id })
                        }}
                      >
                        <option value="">{asset.assetId ? '已绑定素材' : '选择画布图片'}</option>
                        {images.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name}
                            {n.data.result ? '' : '（待生成）'}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                )
              })}
          </div>
        </section>
      ))}
      <ConfirmationDialog
        open={!!deleting}
        options={{
          title: `删除 ${deletingAsset?.name ?? '资产'}？`,
          description: deleting?.count ? `影响 ${deleting.count} 个镜头` : undefined,
          confirmLabel: '删除',
          destructive: true,
        }}
        confirmDisabled={!deletingAsset}
        answer={(accepted) => {
          if (!accepted || !deleting) {
            setDeleting(null)
            setError('')
            return
          }
          try {
            if (
              onChange(
                deleteScriptAsset(readDoc(), deleting.assetId, deleting.mode, deleting.fingerprint),
              ) === false
            )
              throw new Error('删除未应用，请检查画布保存状态')
            setDeleting(null)
            setError('')
          } catch (e) {
            setError(e instanceof Error ? e.message : '删除失败')
          }
        }}
      >
        {deleting && (
          <div className="space-y-4">
            {deleting.count > 0 && (
              <div className="grid gap-2">
                <Button
                  variant="secondary"
                  aria-pressed={deleting.mode === 'keep_text'}
                  className="justify-start aria-pressed:border-contrast/70"
                  onClick={() => setDeleting({ ...deleting, mode: 'keep_text' })}
                >
                  保留文字
                </Button>
                <Button
                  variant="secondary"
                  aria-pressed={deleting.mode === 'clear_refs'}
                  disabled={deletingAsset?.kind === 'prop'}
                  className="justify-start aria-pressed:border-contrast/70"
                  onClick={() => setDeleting({ ...deleting, mode: 'clear_refs' })}
                >
                  清除资产引用
                </Button>
              </div>
            )}
            {error && (
              <div className="flex items-center justify-between gap-2">
                <Alert>{error}</Alert>
                {error && deletingAsset && (
                  <Button variant="ghost" onClick={() => startDelete(deleting.assetId)}>
                    重新核对
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </ConfirmationDialog>
    </div>
  )
}

function AssetNameField({
  asset,
  readDoc,
  onChange,
}: {
  asset: ScriptAsset
  readDoc: () => ScriptDocument
  onChange: Change
}) {
  const [draft, setDraft] = useState<{ value: string; before: string } | null>(null),
    [preview, setPreview] = useState<ScriptAssetRename | null>(null),
    [error, setError] = useState('')
  const registry = useContext(ScriptPromptDraftContext)
  useLayoutEffect(() =>
    registry?.register(() => {
      if (!draft || draft.value === asset.name) return true
      setError('名称草稿尚未保存，请先确认替换或撤销')
      return false
    }),
  )
  const cancel = () => {
    setDraft(null)
    setPreview(null)
    setError('')
  }
  const review = () => {
    if (!draft) return
    try {
      const doc = readDoc()
      if (doc.assets.find((a) => a.id === asset.id)?.name !== draft.before)
        throw new Error('名称已更新，请撤销当前草稿后重新编辑')
      const next = previewScriptAssetRename(doc, asset.id, draft.value)
      setError('')
      if (!next.changes.length) {
        if (onChange(renameScriptAsset(doc, next)) === false)
          throw new Error('修改未应用，请检查画布状态')
        cancel()
      } else setPreview(next)
    } catch (e) {
      setError(e instanceof Error ? e.message : '修改失败')
    }
  }
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center">
        <Input
          aria-label={`${asset.name} 名称`}
          maxLength={200}
          value={draft?.value ?? asset.name}
          className="h-8 min-w-0 flex-1 border-0 bg-transparent px-2 py-1 focus-visible:outline-none"
          onChange={(e) => setDraft({ before: draft?.before ?? asset.name, value: e.target.value })}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              review()
            }
            if (e.key === 'Escape' && draft) {
              e.preventDefault()
              e.stopPropagation()
              cancel()
            }
          }}
        />
        {draft && (
          <>
            <IconButton aria-label={`保存 ${asset.name} 名称`} onClick={review}>
              <Check />
            </IconButton>
            <IconButton aria-label={`撤销 ${asset.name} 名称`} onClick={cancel}>
              <X />
            </IconButton>
          </>
        )}
      </div>
      {error && !preview && <Alert>{error}</Alert>}
      <ConfirmationDialog
        open={!!preview}
        wide
        options={{
          title: preview ? `替换名称：${preview.beforeName} → ${preview.name}` : '替换名称',
          confirmLabel: '确认替换',
        }}
        answer={(accepted) => {
          if (!accepted || !preview) {
            cancel()
            return
          }
          try {
            if (onChange(renameScriptAsset(readDoc(), preview)) === false)
              throw new Error('修改未应用，请检查画布状态')
            cancel()
          } catch (e) {
            setError(e instanceof Error ? e.message : '修改失败')
          }
        }}
      >
        {preview && (
          <>
            <div className="max-h-[55dvh] space-y-3 overflow-auto">
              {preview.changes.map((change, i) => (
                <div
                  key={`${change.shotId}:${change.field}:${i}`}
                  className="border-b border-line pb-3"
                >
                  <p className="mb-1 text-muted-foreground">
                    镜头 {change.shotNumber} · {change.field}
                  </p>
                  <p className="whitespace-pre-wrap text-muted-foreground line-through">
                    {change.before}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{change.after}</p>
                </div>
              ))}
            </div>
            {error && (
              <div className="mt-3 flex items-center justify-between gap-2">
                <Alert>{error}</Alert>
                <Button variant="ghost" onClick={review}>
                  重新核对
                </Button>
              </div>
            )}
          </>
        )}
      </ConfirmationDialog>
    </div>
  )
}

function AssetDescription({
  asset,
  onChange,
}: {
  asset: ScriptAsset
  onChange: (value: string) => boolean | void
}) {
  const [draft, setDraft] = useState<{ value: string; before: string } | null>(null),
    [error, setError] = useState('')
  const registry = useContext(ScriptPromptDraftContext)
  const flush = () => {
    if (!draft) return true
    if (asset.description !== draft.before) {
      setError('描述已更新，当前草稿未覆盖新内容')
      return false
    }
    try {
      if (onChange(draft.value) === false) throw new Error('修改未应用，请检查画布状态')
      setDraft(null)
      setError('')
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : '修改失败')
      return false
    }
  }
  useLayoutEffect(() => registry?.register(flush))
  return (
    <>
      <textarea
        aria-label={`${asset.name} 描述`}
        maxLength={4000}
        rows={3}
        placeholder="形象或场景描述"
        className={scriptFieldClass}
        value={draft?.value ?? asset.description}
        onChange={(e) =>
          setDraft({ before: draft?.before ?? asset.description, value: e.target.value })
        }
        onBlur={flush}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && draft) {
            e.preventDefault()
            e.stopPropagation()
            setDraft(null)
            setError('')
          }
        }}
      />
      {error && (
        <div className="flex items-center gap-1">
          <Alert>{error}</Alert>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(null)
              setError('')
            }}
          >
            撤销
          </Button>
        </div>
      )}
    </>
  )
}
