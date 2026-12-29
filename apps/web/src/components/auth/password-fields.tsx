import { Input } from '@opengencanvas/ui/components/ui/input'
export function PasswordFields() {
  return (
    <>
      <label>
        新密码
        <Input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          placeholder="12–128 个字符"
          required
        />
      </label>
      <label>
        确认密码
        <Input
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
      </label>
    </>
  )
}
