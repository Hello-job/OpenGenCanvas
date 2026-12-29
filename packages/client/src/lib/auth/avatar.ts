import { defaultAvatarColors } from '@opengencanvas/client/constants/avatars'

export function defaultAvatarSrc(userId: string) {
  let hash = 2166136261
  for (const character of userId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  const color = defaultAvatarColors[(hash >>> 0) % defaultAvatarColors.length]
  return `${import.meta.env.BASE_URL}avatars/soft-m-v1/thumbnails/${color}.png`
}
