import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import {
  scriptMediaVersions,
  selectScriptMediaVersion,
} from '@/pages/canvas/editor/script/versions'

export function ScriptVersionList({
  c,
  shotId,
  kind,
  onClose,
  onBusyChange,
}: {
  c: ScriptNodeController
  shotId: string
  kind: 'image' | 'video'
  onClose: () => void
  onBusyChange: (value: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const versions = scriptMediaVersions(c.node, c.nodes, shotId, kind)
  const selectVersion = async (id: string, useForVideo = false) => {
    if (c.locked || busy) return
    setBusy(true)
    onBusyChange(true)
    setError('')
    try {
      if (!c.persistence) throw new Error('保存服务不可用')
      await c.persistence.controller.beforeOperation()
      const state = c.editor.read()
      const source = state.nodes.find((node) => node.id === c.node.id)
      if (!state.writable || !source?.data.script) throw new Error('脚本已删除或当前只读')
      const next = selectScriptMediaVersion(source, state.nodes, shotId, kind, id)
      if (useForVideo) {
        c.editor.commands.setScriptView(source.id, {
          ...next,
          activeVersions: source.data.scriptView?.activeVersions,
          generator: {
            ...next.generator,
            imageVersionIds: { ...next.generator?.imageVersionIds, [shotId]: id },
          },
        })
      } else c.editor.commands.setScriptView(source.id, next)
      await c.persistence.controller.flush()
      if (useForVideo) {
        c.openPanel('video')
        c.setShotIds([shotId])
        c.setWorkspace(null)
        onClose()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '版本选择未保存，请重试')
      c.fail(e)
    } finally {
      setBusy(false)
      onBusyChange(false)
    }
  }
  return (
    <>
      {error && <Alert className="mb-3">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        {versions.map((version, index) => {
          const imageVersions =
            kind === 'video' ? scriptMediaVersions(c.node, c.nodes, shotId, 'image') : []
          const sourceIndex = imageVersions.findIndex(
            (image) => image.id === version.sourceImageVersionId,
          )
          return (
            <article key={version.id} className="space-y-2 border-b border-line pb-3">
              <p className="flex flex-wrap gap-2 text-muted-foreground">
                <span>
                  版本 {index + 1}
                  {version.isActive ? ' · 当前' : ''}
                </span>
                <time dateTime={version.createdAt}>
                  {new Date(version.createdAt).toLocaleString()}
                </time>
              </p>
              {version.sourceImageVersionId && (
                <p className="text-muted-foreground">
                  图源：{sourceIndex >= 0 ? `图片版本 ${sourceIndex + 1}` : '历史图片版本'}
                </p>
              )}
              {version.media ? (
                kind === 'image' ? (
                  <img
                    src={version.media.url}
                    alt={`图片版本 ${index + 1}`}
                    className="max-h-80 w-full object-contain"
                  />
                ) : (
                  <video src={version.media.url} controls className="max-h-80 w-full">
                    <track kind="captions" />
                  </video>
                )
              ) : (
                <p className="py-8 text-center text-muted-foreground">素材不可用</p>
              )}
              <div className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={c.locked || busy || version.isActive || !version.media}
                  onClick={() => void selectVersion(version.id)}
                >
                  {version.isActive ? '当前版本' : '设为当前'}
                </Button>
                {kind === 'image' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={c.locked || busy || !version.media}
                    onClick={() => void selectVersion(version.id, true)}
                  >
                    用于视频
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!version.node || busy}
                  onClick={() => {
                    if (!version.node) return
                    c.editor.commands.select(version.node.id)
                    onClose()
                    c.setWorkspace(null)
                  }}
                >
                  定位节点
                </Button>
                {version.media && (
                  <a
                    href={version.media.url}
                    download
                    className="inline-block min-h-8 px-2 py-1 text-muted-foreground underline"
                  >
                    下载
                  </a>
                )}
              </div>
            </article>
          )
        })}
      </div>
      {!versions.length && (
        <p className="py-12 text-center text-muted-foreground">
          暂无{kind === 'image' ? '图片' : '视频'}版本
        </p>
      )}
    </>
  )
}
