import { avatarImage, avatarPortraits } from '@openmera/client/lib/tool-media'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { useStore } from 'zustand'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { scriptAssetMedia } from '@/pages/canvas/editor/script/document'
import { videoReferences as t } from '@/i18n/messages/video-references'
import type { MediaAsset } from '@/types/media'

export function CharacterPicker({
  choose,
  disabled,
}: {
  choose: (name: string, url: string, asset?: MediaAsset) => void
  disabled: boolean
}) {
  const editor = useCanvasEditor()
  const nodes = useStore(editor.document, (s) => s.nodes)
  const media = useToolMedia()
  const script = nodes.flatMap((n) =>
    (n.data.script?.assets ?? []).flatMap((a) => {
      if (a.kind !== 'character') return []
      const asset = scriptAssetMedia(a, nodes, n.data.scriptAssets)
      return asset ? [{ name: a.name, url: asset.url, asset }] : []
    }),
  )
  const gallery = (items: { name: string; url: string; asset?: MediaAsset }[]) => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(({ name, url, asset }) => (
        <Button
          key={name + url}
          variant="ghost"
          disabled={disabled}
          className="h-auto min-w-0 flex-col gap-1 rounded-lg p-1"
          onClick={() => choose(name, url, asset)}
        >
          <img
            className="aspect-square w-full rounded-lg object-cover"
            src={url}
            loading="lazy"
            alt=""
          />
          <span className="w-full truncate text-xs">{name}</span>
        </Button>
      ))}
    </div>
  )
  return (
    <>
      {!!script.length && (
        <>
          <h3>{t.scripts}</h3>
          {gallery(script)}
        </>
      )}
      <h3>{t.portraits}</h3>
      {gallery(
        avatarPortraits.map(({ name, cover }) => ({
          name,
          url: media('example.digital-human.' + cover, avatarImage(cover)),
        })),
      )}
    </>
  )
}
