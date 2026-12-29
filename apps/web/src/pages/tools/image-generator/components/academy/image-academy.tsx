import { useState } from 'react'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ProductExamples } from '@/pages/tools/product-set'
import { productExamples } from '@opengencanvas/client/lib/product-set/examples'
import { productTools, type ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function ImageAcademy() {
  const [tool, setTool] = useState<ProductTool>()
  const media = useToolMedia()
  return (
    <section aria-label="Academy" className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 pt-2">
      {tool ? (
        <>
          <Button variant="ghost" className="mb-3 self-start" onClick={() => setTool(undefined)}>
            <ArrowLeft className="size-3.5" />
            全部案例
          </Button>
          <ProductExamples key={tool} tool={tool} />
        </>
      ) : (
        <>
          <details className="mb-6 border-b border-line pb-4">
            <summary className="flex min-h-8 cursor-pointer items-center gap-2 font-medium">
              <BookOpen className="size-3.5" />
              图片生成器
            </summary>
            <ol className="list-decimal space-y-3 py-4 pl-5 leading-6 text-soft">
              <li>选择模型或模板，添加参考图并填写提示词；模板只更新输入。</li>
              <li>调整张数和比例，点击生成。任务结果显示在作品中。</li>
              <li>打开作品可查看版本；选中图片后可只生成该位置，或生成整组新版本。</li>
              <li>草稿自动保存。读取或保存失败时保留当前输入，重新读取前先核对草稿。</li>
            </ol>
          </details>
          <div className="grid auto-cols-[minmax(260px,40%)] grid-flow-col items-start gap-4 overflow-x-auto pb-4">
            {productTools.map((item) => (
              <Button
                key={item.id}
                variant="ghost"
                pressScale={1}
                onClick={() => setTool(item.id)}
                className="block h-auto overflow-hidden rounded-xl p-0 text-left"
              >
                <img
                  src={media(
                    `example.${productExamples[item.id][0].id}.output-1`,
                    productExamples[item.id][0].outputs[0].src,
                  )}
                  alt=""
                  loading="lazy"
                  className="aspect-video w-full rounded-xl object-cover"
                />
                <span className="mt-3 block font-medium">{item.name}</span>
              </Button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
