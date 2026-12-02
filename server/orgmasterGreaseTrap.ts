import { z } from 'zod'
import type { GovernanceActorContext } from '../src/governance/types'
import type { OrgmasterDatabase } from './orgmasterDatabase'
import { persistenceActorContext } from './orgmasterPersistenceRepository'

const commandSchema = z
  .object({
    contractVersion: z.literal('orgmaster.grease-trap-command.v1'),
    assignmentRole: z.literal('administrator').optional(),
    commandId: z.string().uuid(),
    principalId: z.string().trim().min(1).max(255),
    employeeId: z.string().trim().min(1).max(255),
    expectedRevision: z.string().regex(/^[0-9]{1,18}$/),
    status: z.enum(['active', 'retired']),
    validFrom: z.string().datetime(),
    validUntil: z.string().datetime().nullable(),
    reason: z.string().trim().max(240).optional().transform(value => value || '未填寫變更原因'),
  })
  .strict()
  .refine(
    (row) =>
      row.validUntil === null ||
      Date.parse(row.validUntil) > Date.parse(row.validFrom),
  )
export class GreaseTrapQualificationError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}
const errors: Record<string, number> = {
  IDENTITY_CONTEXT_REQUIRED: 401,
  AUTH_RECENT_REQUIRED: 403,
  GREASE_TRAP_ADMIN_REQUIRED: 403,
  GREASE_TRAP_REQUEST_INVALID: 400,
  GREASE_TRAP_TARGET_INACTIVE: 409,
  GREASE_TRAP_CONFLICT: 409,
}
export function createGreaseTrapQualificationService(
  database:
    | Pick<OrgmasterDatabase, 'query'>
    | (() => Pick<OrgmasterDatabase, 'query'>),
  beforeQuery?: () => Promise<void>,
) {
  return {
    async manage(actor: GovernanceActorContext, value?: unknown) {
      const parsed = value === undefined ? null : commandSchema.safeParse(value)
      if (parsed && !parsed.success)
        throw new GreaseTrapQualificationError(
          400,
          'GREASE_TRAP_REQUEST_INVALID',
        )
      try {
        await beforeQuery?.()
        const target = typeof database === 'function' ? database() : database
        const result = await target.query(
          'SELECT orgmaster_core.manage_grease_trap_qualification_v1($1::jsonb,$2::jsonb) AS result',
          [
            JSON.stringify({
              ...persistenceActorContext(actor),
              principalId: actor.principalId,
            }),
            parsed ? JSON.stringify(parsed.data) : null,
          ],
        )
        if (result.rows.length !== 1 || !result.rows[0].result)
          throw new Error('missing_result')
        return result.rows[0].result
      } catch (error) {
        const code = error instanceof Error ? error.message : ''
        throw new GreaseTrapQualificationError(
          Object.hasOwn(errors, code) ? errors[code] : 503,
          Object.hasOwn(errors, code)
            ? code
            : 'GREASE_TRAP_QUALIFICATION_UNAVAILABLE',
        )
      }
    },
  }
}
