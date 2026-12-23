import { Avatar, type AvatarProps } from '@openmera/ui/components/ui/beui/avatar'
import { defaultAvatarSrc } from '@openmera/client/lib/auth/avatar'

export function UserAvatar({ userId, ...props }: Omit<AvatarProps, 'src'> & { userId: string }) {
  return <Avatar {...props} src={defaultAvatarSrc(userId)} />
}
