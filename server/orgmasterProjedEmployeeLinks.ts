import type { GovernanceActorContext } from '../src/governance/types'
import type { ProjedEmployeeLinkCommand } from '../src/governance/projedUsers'
import type { ManagedDirectoryPortV1 } from './orgmasterManagedDirectoryPort'
import type { OrgmasterDatabase } from './orgmasterDatabase'
import { persistenceActorContext } from './orgmasterPersistenceRepository'

export class ProjedUserError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}

export function parseProjedEmployeeLinkCommand(value: unknown): ProjedEmployeeLinkCommand {
  const row = value as Record<string, unknown> | null
  if (!row || Array.isArray(row) || Object.keys(row).sort().join(',') !== 'action,commandId,employeeId,expectedRevision,googleSubject,linkRevision'
    || !['link-employee', 'unlink-employee'].includes(String(row.action))
    || typeof row.commandId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(row.commandId)
    || typeof row.employeeId !== 'string' || !row.employeeId || row.employeeId.length > 255 || row.employeeId.trim() !== row.employeeId
    || typeof row.googleSubject !== 'string' || !row.googleSubject || row.googleSubject.length > 255 || row.googleSubject.trim() !== row.googleSubject
    || /[\u0000-\u001f\u007f]/u.test(row.employeeId + row.googleSubject)
    || typeof row.expectedRevision !== 'string' || !/^[0-9]{1,19}:[0-9]{1,19}$/u.test(row.expectedRevision)
    || typeof row.linkRevision !== 'string' || !/^(0|[1-9][0-9]{0,18})$/u.test(row.linkRevision)
    || BigInt(row.linkRevision) >= 9_223_372_036_854_775_807n) throw new ProjedUserError(400, 'PROJED_USER_REQUEST_INVALID')
  return row as unknown as ProjedEmployeeLinkCommand
}

export async function manageProjedEmployeeLink(database: Pick<OrgmasterDatabase, 'query'>,
  actor: GovernanceActorContext, command: ProjedEmployeeLinkCommand, directory?: Pick<ManagedDirectoryPortV1, 'readByDirectoryKey'>,
  reserveDirectoryRead?: () => Promise<void>) {
  const trustedActor = JSON.stringify({ ...persistenceActorContext(actor), principalId: actor.principalId })
  const request = JSON.stringify(command)
  const result = await database.query('SELECT orgmaster_core.prepare_projed_employee_link_v1($1::jsonb,$2::jsonb) AS target', [trustedActor, request])
  const target = result.rows[0]?.target as { replay: boolean; directoryCustomerId: string; directoryUserId: string } | undefined
  if (!target || result.rows.length !== 1) throw new ProjedUserError(503, 'PROJED_USER_DIRECTORY_UNAVAILABLE')
  let observation: unknown = null
  if (!target.replay && command.action === 'link-employee') {
    if (!directory) throw new ProjedUserError(503, 'PROJED_EMPLOYEE_DIRECTORY_UNAVAILABLE')
    await reserveDirectoryRead?.()
    const live = await directory.readByDirectoryKey(target.directoryCustomerId, target.directoryUserId)
    if (!live.ok) throw new ProjedUserError(live.kind === 'retryable_error' ? 503 : 409, live.kind === 'retryable_error' ? 'PROJED_EMPLOYEE_DIRECTORY_UNAVAILABLE' : 'PROJED_EMPLOYEE_LINK_TARGET_INVALID')
    if (live.user.customerId !== target.directoryCustomerId || live.user.userId !== target.directoryUserId
      || live.user.userId !== command.googleSubject || live.user.directoryState !== 'present') {
      throw new ProjedUserError(409, 'PROJED_EMPLOYEE_LINK_TARGET_INVALID')
    }
    observation = { customerId: live.user.customerId, userId: live.user.userId,
      directoryState: live.user.directoryState, observedAt: live.observedAt }
  }
  const saved = await database.query('SELECT orgmaster_core.manage_projed_employee_link_v1($1::jsonb,$2::jsonb,$3::jsonb) AS result',
    [trustedActor, request, observation ? JSON.stringify(observation) : null])
  if (saved.rows.length !== 1 || !saved.rows[0]?.result) throw new ProjedUserError(503, 'PROJED_USER_DIRECTORY_UNAVAILABLE')
  return saved.rows[0].result
}
