import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useState, type AudioHTMLAttributes } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Check, FolderOpen, Play, Search } from 'lucide-react'
import type { components } from '@opengencanvas/contracts'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { listMediaAssets } from '@/services/api/media-assets'
import type { getDigitalHumanOptions } from '@/services/api/digital-human'
import { CreationDialog } from '@/components/platform/creation-dialog'
import { avatarImage, avatarPortraits } from '@opengencanvas/client/lib/tool-media'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function AvatarAudioPlayer(props: AudioHTMLAttributes<HTMLAudioElement>) {
  // Uploaded driving audio and supplier voice samples do not have caption tracks.
  // oxlint-disable-next-line jsx-a11y/media-has-caption
  return <audio {...props} controls />
}

export type AvatarPortrait = (typeof avatarPortraits)[number]
type Voice = Awaited<ReturnType<typeof getDigitalHumanOptions>>['voices'][number]
type AudioAsset = components['schemas']['AudioAsset']

export function AvatarCharacters({
  open,
  disabled,
  selected,
  onOpenChange,
  onPreset,
  onLibrary,
}: {
  open: boolean
  disabled: boolean
  selected?: string
  onOpenChange: (open: boolean) => void
  onPreset: (p: AvatarPortrait) => void
  onLibrary: () => void
}) {
  const media = useToolMedia()
  return (
    <CreationDialog title="角色库" open={open} onOpenChange={onOpenChange}>
      <div className="flex gap-2">
        <Button disabled={disabled} size="sm" variant="secondary" onClick={onLibrary}>
          <FolderOpen className="size-3.5" />
          我的素材
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {avatarPortraits.map((p) => (
          <button
            key={p.cover}
            disabled={disabled}
            type="button"
            aria-pressed={selected === p.name}
            onClick={() => onPreset(p)}
            className="grid min-w-0 gap-2 text-left text-sm"
          >
            <img
              alt=""
              src={media(`example.digital-human.${p.cover}`, avatarImage(p.cover))}
              className="aspect-[3/4] w-full rounded-xl object-cover"
            />
            <span className="flex items-center gap-2">
              {p.name}
              {selected === p.name && <Check className="size-3.5" />}
            </span>
          </button>
        ))}
      </div>
    </CreationDialog>
  )
}
export function AvatarVoices({
  open,
  voices,
  value,
  disabled,
  onOpenChange,
  onSelect,
}: {
  open: boolean
  voices: Voice[]
  value?: string
  disabled: boolean
  onOpenChange: (o: boolean) => void
  onSelect: (v: Voice | undefined) => void
}) {
  const [search, setSearch] = useState('')
  const [sample, setSample] = useState<Voice>()
  const filtered = voices.filter((v) => v.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <CreationDialog
      title="选择音色"
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setSample(undefined)
          setSearch('')
        }
        onOpenChange(next)
      }}
    >
      <label className="relative">
        <Search className="pointer-events-none absolute top-3 left-3 size-3.5 text-soft" />
        <Input
          aria-label="搜索音色"
          placeholder="搜索音色"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-9"
        />
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {!search.trim() && (
          <Button
            disabled={disabled}
            variant="ghost"
            aria-pressed={!value}
            onClick={() => {
              setSample(undefined)
              setSearch('')
              onSelect(undefined)
            }}
            className="justify-start rounded-xl bg-field"
          >
            默认音色{!value && <Check className="size-3.5" />}
          </Button>
        )}
        {filtered.map((v) => (
          <div key={v.id} className="flex items-center gap-1 rounded-xl bg-field p-1">
            <Button
              disabled={disabled}
              variant="ghost"
              aria-pressed={v.id === value}
              onClick={() => {
                setSample(undefined)
                setSearch('')
                onSelect(v)
              }}
              className="min-w-0 flex-1 justify-start truncate"
            >
              {v.name}
              {v.id === value && <Check className="size-3.5" />}
            </Button>
            {v.sampleUrl && (
              <IconButton aria-label={'试听' + v.name} onClick={() => setSample(v)}>
                <Play />
              </IconButton>
            )}
          </div>
        ))}
      </div>
      {!filtered.length && search.trim() && <span className="text-soft">{'没有匹配的音色'}</span>}
      {open && sample?.sampleUrl && (
        <AvatarAudioPlayer
          key={sample.id}
          controls
          autoPlay
          aria-label={sample.name + '音色示例'}
          src={sample.sampleUrl}
          className="w-full"
        />
      )}
    </CreationDialog>
  )
}
export function AvatarAudioLibrary({
  open,
  userId,
  scopeId,
  disabled,
  onOpenChange,
  onSelect,
}: {
  open: boolean
  userId: string
  scopeId: string
  disabled: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (a: AudioAsset) => void
}) {
  const list = useInfiniteQuery({
    queryKey: ['avatar-audio-library', userId, scopeId],
    queryFn: ({ pageParam, signal }) => listMediaAssets(scopeId, 'audio', pageParam, signal),
    enabled: open,
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
  })
  const items =
    list.data?.pages.flatMap((p) => p.items).filter((item) => item.kind === 'audio') ?? []
  return (
    <CreationDialog title="选择驱动音频" open={open} onOpenChange={onOpenChange}>
      <FormError>{list.error?.message}</FormError>
      {list.isPending && <Spinner aria-label="读取音频" />}
      {list.isSuccess && !items.length && <span className="text-soft">暂无音频素材</span>}
      {items.map(
        (item, i) =>
          item.kind === 'audio' && (
            <div
              key={item.asset.id}
              className="grid gap-2 rounded-xl bg-field p-3 sm:grid-cols-[1fr_auto] sm:items-center"
            >
              <AvatarAudioPlayer
                controls
                preload="none"
                aria-label={'音频 ' + (i + 1)}
                src={item.asset.url}
                className="h-9 w-full"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() => onSelect(item.asset)}
              >
                使用音频 {i + 1}
              </Button>
            </div>
          ),
      )}
      {list.isError && <Button onClick={() => void list.refetch()}>重新读取</Button>}
      {list.hasNextPage && (
        <Button
          variant="ghost"
          disabled={list.isFetching}
          onClick={() => void list.fetchNextPage()}
        >
          更多
        </Button>
      )}
    </CreationDialog>
  )
}
