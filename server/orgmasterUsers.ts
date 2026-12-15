import type { GovernanceActorContext } from '../src/governance/types'
import type { OrgmasterDatabase } from './orgmasterDatabase'
import { persistenceActorContext, persistenceTransactionDatabaseOr } from './orgmasterPersistenceRepository'
import { projectUserEmployeeRelationships } from './orgmasterUserEmployeeRelationships'
import type { UserSystemId } from '../src/governance/users'
export class UserDirectoryError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
export function createUsersService(database: Pick<OrgmasterDatabase, 'query'> | (() => Pick<OrgmasterDatabase, 'query'>), beforeQuery?: () => Promise<void>) {
  return { async read(actor: GovernanceActorContext, applicationId?: UserSystemId) {
    try {
      await beforeQuery?.()
      const target = persistenceTransactionDatabaseOr(typeof database === 'function' ? database() : database)
      const result = await target.query('SELECT orgmaster_core.read_user_directory_v2($1::jsonb,$2::text) AS result', [JSON.stringify({ ...persistenceActorContext(actor), principalId: actor.principalId, includeEmployeeRelationships: true }), applicationId ?? null])
      if (result.rows.length !== 1 || !result.rows[0].result) throw new Error('result_missing')
      // Only reuse rows returned by this authorized directory read. The hint is
      // server-owned and older readers can ignore it. Keep the private payload
      // out of the public snapshot, including on an empty result.
      const { _employeeRelationships, ...snapshot } = result.rows[0].result
      return await projectUserEmployeeRelationships(target, snapshot, _employeeRelationships)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message === 'USER_DIRECTORY_ADMIN_REQUIRED') throw new UserDirectoryError(403, message)
      if (message === 'IDENTITY_CONTEXT_REQUIRED') throw new UserDirectoryError(401, message)
      if (message === 'USER_DIRECTORY_REQUEST_INVALID') throw new UserDirectoryError(400, message)
      throw new UserDirectoryError(503, 'USER_DIRECTORY_UNAVAILABLE')
    }
  } }
}
