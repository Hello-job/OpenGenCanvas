import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useQuery } from '@tanstack/react-query'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { listImageTasks } from '@/services/api/image-generation'
export function EditorImageHistory({ onPick }: { onPick: (url: string) => void }) {
  const editor = useCanvasEditor(),
    scope = editor.read().scopeId
  const history = useQuery({
    queryKey: ['editor-image-history', scope],
    queryFn: () => listImageTasks(undefined, scope),
  })
  if (history.isError) return <Alert>历史图片读取失败</Alert>
  return (
    <div className="grid grid-cols-3 gap-2">
      {history.data?.tasks.flatMap((t) =>
        t.result && t.result.contentType.startsWith('image/')
          ? [
              <button key={t.id} aria-label="添加历史图片" onClick={() => onPick(t.result!.url)}>
                <img
                  src={t.result.url}
                  alt=""
                  className="aspect-square rounded-control object-cover"
                />
              </button>,
            ]
          : [],
      )}
    </div>
  )
}
