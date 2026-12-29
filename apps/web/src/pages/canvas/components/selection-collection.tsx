import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { useCanvasEditor } from './context'
import { expandSelection } from '../editor/groups/membership'

export function SelectionCollection({ ids }: { ids: string[] }) {
  const editor = useCanvasEditor()
  const [folder, setFolder] = useState('收藏'),
    [tags, setTags] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  async function save() {
    const { nodes, scopeId, writable } = editor.read()
    if (!writable || busy || !scopeId) return
    const selected = expandSelection(nodes, ids)
    const items = nodes.flatMap((n) =>
      selected.has(n.id) && n.data.result ? [{ kind: n.type, id: n.data.result.id }] : [],
    )
    if (!items.length) {
      setMessage('选区没有图片、视频或音频')
      return
    }
    setBusy(true)
    try {
      await accountRequest('media-assets/collections', {
        scopeId,
        folder: folder.trim(),
        tags: [
          ...new Set(
            tags
              .split(/[,，]/)
              .map((t) => t.trim())
              .filter(Boolean),
          ),
        ],
        items,
      })
      await editor.queryClient.invalidateQueries({ queryKey: ['media-library'] })
      setMessage('已将 ' + items.length + ' 项保存至「' + folder.trim() + '」')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" className="h-8 px-2">
          存入素材库
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="z-[1100] grid w-60 gap-2 rounded-dialog border border-line bg-panel p-3 text-sm shadow-panel">
          <input
            aria-label="文件夹"
            className="h-8 rounded-control bg-field px-2"
            maxLength={80}
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
          />
          <input
            aria-label="标签"
            className="h-8 rounded-control bg-field px-2"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="标签，用逗号分隔"
          />
          <Button className="h-8" disabled={busy || !folder.trim()} onClick={() => void save()}>
            保存选中媒体
          </Button>
          {message && <span role="status">{message}</span>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
