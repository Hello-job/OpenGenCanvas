import { BookOpen, ChevronDown } from 'lucide-react'

const topics = [
  [
    '提示词与参考素材',
    '选择模型，填写提示词。按模型能力添加图片或视频参考；标为“开始图片”的参考用于首帧。',
  ],
  ['输出配置', '分辨率、时长、比例和声音使用当前模型允许的值。更多配置从参数栏按需打开。'],
  ['任务与作品', '点击生成后在作品中查看进度、播放和下载。搜索与状态筛选不会触发生成。'],
  [
    '复用与恢复',
    '打开作品可复用提示词或完整设置。原模型停用或修订改变时，需要显式重新选择模型。提交结果未知时，先核对任务，再按原请求重试。',
  ],
] as const

export function VideoAcademy() {
  return (
    <section aria-label="视频帮助" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
      <div className="flex min-h-10 items-center gap-2 font-medium">
        <BookOpen className="size-3.5" />
        视频生成器
      </div>
      <div className="divide-y divide-line">
        {topics.map(([title, content]) => (
          <details key={title} className="group py-2">
            <summary className="flex min-h-10 cursor-pointer items-center justify-between gap-3 font-medium">
              {title}
              <ChevronDown className="size-3.5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <p className="max-w-prose py-3 leading-6 text-soft">{content}</p>
          </details>
        ))}
      </div>
    </section>
  )
}
