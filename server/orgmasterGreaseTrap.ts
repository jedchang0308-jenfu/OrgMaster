import { z } from 'zod'
import type { GovernanceActorContext } from '../src/governance/types'
import type { OrgmasterDatabase } from './orgmasterDatabase'
import { persistenceActorContext, persistenceTransactionDatabaseOr } from './orgmasterPersistenceRepository'
import type { GreaseTrapQualifications } from '../src/governance/greaseTrap'
import type { FirebaseIdentityProvider } from './orgmasterFirebaseIdentityProvider'

export const greaseTrapCommandSchema = z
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
  readAccountEmails?: FirebaseIdentityProvider['readAccountEmails'],
) {
  return {
    async history(actor: GovernanceActorContext, cursor = 0) {
      try {
        await beforeQuery?.()
        const target = persistenceTransactionDatabaseOr(typeof database === 'function' ? database() : database)
        const result = await target.query('SELECT orgmaster_core.read_grease_trap_changes_v1($1::jsonb,$2::integer) AS result', [
          JSON.stringify({ ...persistenceActorContext(actor), principalId: actor.principalId }), cursor,
        ])
        if (!result.rows[0]?.result) throw new Error('missing_result')
        return result.rows[0].result
      } catch (error) {
        const code = error instanceof Error ? error.message : ''
        throw new GreaseTrapQualificationError(Object.hasOwn(errors, code) ? errors[code] : 503,
          Object.hasOwn(errors, code) ? code : 'GREASE_TRAP_QUALIFICATION_UNAVAILABLE')
      }
    },
    async manage(actor: GovernanceActorContext, value?: unknown) {
      const parsed = value === undefined ? null : greaseTrapCommandSchema.safeParse(value)
      if (parsed && !parsed.success)
        throw new GreaseTrapQualificationError(
          400,
          'GREASE_TRAP_REQUEST_INVALID',
        )
      try {
        await beforeQuery?.()
        const target = persistenceTransactionDatabaseOr(typeof database === 'function' ? database() : database)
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
        const directory = result.rows[0].result as GreaseTrapQualifications
        const people = [...directory.users, ...(directory.administrators ?? [])]
        // Enrich only an already-authorized directory. Metadata failures must not
        // turn a successful appointment into an apparent failed/uncertain write.
        if (readAccountEmails && people.length) {
          try {
            const accounts = await target.query<{ principalId: string; employeeId: string; issuer: string; subject: string }>(
              `SELECT principal_id AS "principalId", min(employee_id) AS "employeeId",
                min(principal_issuer) AS issuer, min(principal_subject) AS subject
               FROM orgmaster_contract.v_active_principal_accounts_v1
               WHERE principal_id = ANY($1::text[]) AND employee_status = 'active'
                 AND account_type IN ('human_personal', 'human_privileged')
               GROUP BY principal_id
               HAVING count(DISTINCT employee_id) = 1
                 AND count(DISTINCT (principal_issuer, principal_subject)) = 1`,
              [[...new Set(people.map(person => person.principalId))]],
            )
            const emails = await readAccountEmails(accounts.rows)
            for (const person of people) {
              const index = accounts.rows.findIndex(account => account.principalId === person.principalId && account.employeeId === person.employeeId)
              person.email = index >= 0 ? emails[index] ?? null : null
            }
          } catch {
            for (const person of people) person.email = null
          }
        }
        return directory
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
