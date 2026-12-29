import { videoGeneratorMessages } from '@/i18n/messages/video-generator'
import { useState } from 'react'
import type { RemakeMode } from '@/lib/video-tool/workflows'
import { videoExampleFile, videoExamples } from '@opengencanvas/client/lib/video-examples'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'

const [product, portrait, scene, collage, beauty, architecture] = videoExamples
const remakeExamples = {
  subject: [product, portrait, beauty],
  motion: [portrait, scene, beauty],
  creative: [collage, architecture, product],
} satisfies Record<RemakeMode['id'], (typeof videoExamples)[number][]>

export function VideoExamples({
  onChoose,
  disabled,
  mode,
}: {
  onChoose: (example: (typeof videoExamples)[number]) => void
  disabled: boolean
  mode?: RemakeMode
}) {
  const examples = mode ? remakeExamples[mode.id] : videoExamples
  const [preview, setPreview] = useState<(typeof videoExamples)[number]>(examples[0])
  const media = useToolMedia()
  const playback = media(`example.video-generator.${preview.id}.video`, videoExampleFile(preview))
  const heading = mode?.name ?? preview.name
  return (
    <section aria-label={videoGeneratorMessages.exampleGallery} className="px-3 pb-4">
      <div className="flex min-h-52 flex-col items-center justify-center gap-3 py-5 md:min-h-[300px]">
        <video
          key={playback}
          controls
          playsInline
          muted
          preload="none"
          poster={media(`example.video-generator.${preview.id}.poster`, preview.cover)}
          src={playback}
          aria-label={preview.name + videoGeneratorMessages.previewSuffix}
          className="aspect-video w-[360px] max-w-full rounded-2xl object-cover"
        />
        <span className="font-semibold">{heading}</span>
      </div>
      <div className="columns-2 gap-2 xl:columns-3">
        {examples.map((ex, i) => (
          <Button
            key={ex.id}
            type="button"
            variant="ghost"
            disabled={disabled}
            aria-label={videoGeneratorMessages.chooseExamplePrefix + ex.name}
            onFocus={() => setPreview(ex)}
            onMouseEnter={() => setPreview(ex)}
            className="group relative mb-2 block h-auto w-full break-inside-avoid overflow-hidden rounded-2xl p-0"
            onClick={() => {
              setPreview(ex)
              onChoose(ex)
            }}
          >
            <img
              src={media(`example.video-generator.${ex.id}.poster`, ex.cover)}
              alt=""
              className={cn(
                'w-full object-cover',
                i % 3 === 0 ? 'aspect-[4/5]' : i % 3 === 1 ? 'aspect-square' : 'aspect-[4/3]',
              )}
            />
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 px-3 pt-6 pb-3 text-left text-white">
              {ex.name}
            </span>
          </Button>
        ))}
      </div>
    </section>
  )
}
