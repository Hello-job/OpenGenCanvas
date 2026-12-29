import { Avatar, type AvatarProps } from '@opengencanvas/ui/components/ui/beui/avatar'
import { defaultAvatarSrc } from '@opengencanvas/client/lib/auth/avatar'

export function UserAvatar({ userId, ...props }: Omit<AvatarProps, 'src'> & { userId: string }) {
  return <Avatar {...props} src={defaultAvatarSrc(userId)} />
}
