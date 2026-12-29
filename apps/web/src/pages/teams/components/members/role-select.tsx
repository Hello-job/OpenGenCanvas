import { teamsMessages } from '@/i18n/messages/teams'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import type { TeamRole } from '@opengencanvas/client/types/teams'
import { roleLabels } from '@/constants/team-roles'
export function RoleSelect({
  value,
  disabled,
  allowAdmin,
  onChange,
  label,
}: {
  value: TeamRole
  disabled?: boolean
  allowAdmin: boolean
  onChange: (role: TeamRole) => void
  label: string
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={(role) => onChange(role as TeamRole)}>
      <SelectTrigger aria-label={label} className="min-w-28">
        <span>{roleLabels[value]}</span>
      </SelectTrigger>
      <SelectContent keepMounted={false}>
        {allowAdmin && <SelectItem value="admin">{teamsMessages.administrator}</SelectItem>}
        <SelectItem value="editor">{teamsMessages.editor}</SelectItem>
        <SelectItem value="viewer">{teamsMessages.viewer}</SelectItem>
      </SelectContent>
    </Select>
  )
}
