import { expandSelection } from '../editor/groups/membership'
import { useRef, useState } from 'react'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import { createGroupArchive, downloadableMembers } from '@/pages/canvas/editor/groups/download'
import { readMediaAssetBytes } from '@/services/api/media-assets'

export function useGroupDownload(editor: CanvasEditor, groupId: string | string[]) {
  const active = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const download = async () => {
    if (active.current) return
    const { nodes } = editor.read()
    const group = nodes.find((node) => node.id === groupId)
    if (!group && !Array.isArray(groupId)) return
    active.current = true
    setBusy(true)
    setError('')
    try {
      const selection = expandSelection(nodes, Array.isArray(groupId) ? groupId : [])
      const blob = await createGroupArchive(
        group
          ? downloadableMembers(nodes, group)
          : nodes.filter((n) => selection.has(n.id) && (!!n.data.result || !!n.data.text.trim())),
        readMediaAssetBytes,
      )
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${(group?.name ?? '选中素材').replace(/[\\/:*?"<>|]/g, '_') || '分组'}.zip`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '下载失败，请重试')
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  return { busy, error, download }
}
