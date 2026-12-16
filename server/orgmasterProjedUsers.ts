import type { GovernanceActorContext } from '../src/governance/types'
import type { OrgmasterDatabase } from './orgmasterDatabase'
import { persistenceActorContext, persistenceTransactionDatabaseOr, withOrgmasterPdmPublication } from './orgmasterPersistenceRepository'
import type { ManagedDirectoryPortV1 } from './orgmasterManagedDirectoryPort'
import { manageProjedEmployeeLink, parseProjedEmployeeLinkCommand, ProjedUserError } from './orgmasterProjedEmployeeLinks'
import { projectUserEmployeeRelationships } from './orgmasterUserEmployeeRelationships'

export { ProjedUserError } from './orgmasterProjedEmployeeLinks'
export function parseProjedUserCommand(value: unknown) {
  const row = value as Record<string, unknown> | null
  if (!row || Array.isArray(row) || Object.keys(row).sort().join(',') !== 'action,commandId,expectedRevision,googleSubject'
    || typeof row.commandId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(row.commandId)
    || typeof row.googleSubject !== 'string' || !row.googleSubject || row.googleSubject.length > 255
    || row.googleSubject.trim() !== row.googleSubject || /[\u0000-\u001f\u007f]/u.test(row.googleSubject)
    || typeof row.expectedRevision !== 'string' || !/^[0-9]{1,19}:[0-9]{1,19}$/u.test(row.expectedRevision)
    || !['disable', 'restore'].includes(String(row.action))) throw new ProjedUserError(400, 'PROJED_USER_REQUEST_INVALID')
  return row
}
const errors: Record<string, number> = {
  PROJED_USER_CONFLICT: 409, PROJED_USER_REQUEST_INVALID: 400, PROJED_USER_NOT_FOUND: 404,
  PROJED_USER_ADMIN_REQUIRED: 403, IDENTITY_CONTEXT_REQUIRED: 401,
  AUTH_RECENT_REQUIRED: 403,
  PROJED_EMPLOYEE_LINK_TARGET_INVALID: 409, PROJED_EMPLOYEE_LINK_PROOF_INVALID: 409,
  PROJED_EMPLOYEE_LINK_CONFLICT: 409, PROJED_EMPLOYEE_DIRECTORY_UNAVAILABLE: 503,
}
export function createProjedUsersService(database: Pick<OrgmasterDatabase, 'query'> | (() => Pick<OrgmasterDatabase, 'query'>), beforeQuery?: () => Promise<void>, directory?: ManagedDirectoryPortV1, reserveDirectoryRead?: () => Promise<void>) {
  return {
    async manage(actor: GovernanceActorContext, value?: unknown) {
      const isEmployeeLink = !!value && typeof value === 'object' && 'action' in value && ['link-employee', 'unlink-employee'].includes(String(value.action))
      const command = value === undefined ? null : isEmployeeLink ? parseProjedEmployeeLinkCommand(value) : parseProjedUserCommand(value)
      try {
        await beforeQuery?.()
        const target = persistenceTransactionDatabaseOr(typeof database === 'function' ? database() : database)
        if (isEmployeeLink) {
          const linkCommand = parseProjedEmployeeLinkCommand(command)
          // The coordinated writer replays its SQL under savepoints. Reuse only
          // this request's verified Directory observation, not a process cache.
          const observations = new Map<string, ReturnType<ManagedDirectoryPortV1['readByDirectoryKey']>>()
          const trustedDirectory = directory && { readByDirectoryKey(customerId: string, userId: string) {
            const key = JSON.stringify([customerId, userId])
            if (!observations.has(key)) observations.set(key, (async () => {
              await reserveDirectoryRead?.()
              return directory.readByDirectoryKey(customerId, userId)
            })())
            return observations.get(key)!
          } }
          const saved = await withOrgmasterPdmPublication(actor.principalId,
            `employee-relationship:${linkCommand.commandId}`, linkCommand,
            database => manageProjedEmployeeLink(database ?? target, actor, linkCommand, trustedDirectory),
            async database => (await (database ?? target).query(
              'SELECT orgmaster_core.manage_projed_user_v1($1::jsonb,NULL) AS result',
              [JSON.stringify({ ...persistenceActorContext(actor), principalId: actor.principalId })])).rows[0].result,
            { advanceLifecycleVersion: true })
          return await projectUserEmployeeRelationships(target, saved)
        }
        const result = await target.query('SELECT orgmaster_core.manage_projed_user_v1($1::jsonb,$2::jsonb) AS result', [
          JSON.stringify({ ...persistenceActorContext(actor), principalId: actor.principalId }), command ? JSON.stringify(command) : null,
        ])
        if (result.rows.length !== 1 || !result.rows[0].result) throw new Error('result_missing')
        return await projectUserEmployeeRelationships(target, result.rows[0].result)
      } catch (error) {
        if (error instanceof ProjedUserError) throw error
        const code = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
        throw new ProjedUserError(Object.hasOwn(errors, code) ? errors[code] : 503,
          Object.hasOwn(errors, code) ? code : 'PROJED_USER_DIRECTORY_UNAVAILABLE')
      }
    },
  }
}
