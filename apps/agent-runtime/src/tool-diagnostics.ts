import type { TSchema } from 'typebox'
import { Errors } from 'typebox/value'

/** Only schema locations and keywords cross RPC, never validator messages or input values. */
export function toolDiagnostics(
  schema: TSchema | undefined,
  args: unknown,
): { path: string; rule: string; field?: string }[] {
  if (!schema) return []
  return Errors(schema, args)
    .flatMap<{ path: string; rule: string; field?: string }>((issue) =>
      issue.keyword === 'required'
        ? issue.params.requiredProperties.map((field) => ({
            path: issue.instancePath,
            rule: issue.keyword,
            field,
          }))
        : [{ path: issue.instancePath, rule: issue.keyword }],
    )
    .slice(0, 8)
}
