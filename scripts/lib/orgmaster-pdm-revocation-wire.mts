import { createHash } from 'node:crypto'
export type OrgmasterPdmRevocationPhase = 'prepare' | 'published' | 'cancelled'
export type OrgmasterPdmRevocationOperation = {
  operationId: string
  baselineVersion: string
  publicationVersion: string
  principalIds: string[]
}
export type PdmRevocationReceipt = {
  contractVersion: 'ai-pdm.session-revocation-receipt.v1'
  eventId: string
  operationId: string
  phase: OrgmasterPdmRevocationPhase
  digest: string
  receiptId: string
  appliedAt: string
}


const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u
const OPAQUE = /^[A-Za-z0-9._:@/-]{1,255}$/u
const INVALID = 'PDM_REVOCATION_RECEIPT_INVALID'


export function pdmRevocationCommand(operation: OrgmasterPdmRevocationOperation, eventId: string, phase: OrgmasterPdmRevocationPhase) {
  const { operationId, baselineVersion, publicationVersion, principalIds } = operation
  if (!UUID.test(operationId) || !UUID.test(eventId) || !OPAQUE.test(baselineVersion)
    || !OPAQUE.test(publicationVersion) || baselineVersion === publicationVersion
    || principalIds.length === 0 || principalIds.length > 4096
    || principalIds.some((id, i) => !OPAQUE.test(id) || (i > 0 && principalIds[i - 1] >= id))) {
    throw new Error('PDM_REVOCATION_COMMAND_INVALID')
  }
  const contractVersion = 'jenfu.pdm-session-revocation.v1'
  const sourceApp = 'orgmaster'
  const targetApp = 'ai-pdm'
  const sourceEpoch = null
  const revokedBefore = null
  const digest = createHash('sha256').update(JSON.stringify([
    contractVersion, sourceApp, targetApp, eventId, operationId, phase,
    baselineVersion, publicationVersion, principalIds, sourceEpoch, revokedBefore,
  ])).digest('hex')
  const command = { contractVersion, sourceApp, targetApp, eventId, operationId, phase,
    baselineVersion, publicationVersion, principalIds, sourceEpoch, revokedBefore, digest } as const
  if (Buffer.byteLength(JSON.stringify(command)) > 1024 * 1024) throw new Error('PDM_REVOCATION_COMMAND_INVALID')
  return command
}

type Command = ReturnType<typeof pdmRevocationCommand>

export function parsePdmRevocationReceipt(value: unknown, command: Command): PdmRevocationReceipt {
  if (command.contractVersion !== 'jenfu.pdm-session-revocation.v1' || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error(INVALID)
  const row = value as Record<string, unknown>
  if (Object.keys(row).length !== 7 || row.contractVersion !== 'ai-pdm.session-revocation-receipt.v1'
    || row.eventId !== command.eventId || row.operationId !== command.operationId
    || row.phase !== command.phase || row.digest !== command.digest
    || typeof row.receiptId !== 'string' || !UUID.test(row.receiptId)
    || typeof row.appliedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(row.appliedAt)
    || !Number.isFinite(Date.parse(row.appliedAt))
    || new Date(row.appliedAt).toISOString() !== row.appliedAt) throw new Error(INVALID)
  return row as PdmRevocationReceipt
}

// Only the isolated three-party fixture supplies a publication client.
// Use the identical closed identity/version checks but a disjoint digest.
export function pdmPublicationCommand(operation: OrgmasterPdmRevocationOperation, eventId: string, phase: OrgmasterPdmRevocationPhase) {
  const base = pdmRevocationCommand(operation, eventId, phase)
  const contractVersion = 'jenfu.pdm-session-publication.v2'
  const digest = createHash('sha256').update(JSON.stringify([
    contractVersion, base.sourceApp, base.targetApp, eventId, base.operationId, phase,
    base.baselineVersion, base.publicationVersion, base.principalIds, null, null,
  ])).digest('hex')
  return { ...base, contractVersion, digest } as const
}

export type PdmPublicationCommand = ReturnType<typeof pdmPublicationCommand>
export type PdmPublicationReceipt = Omit<PdmRevocationReceipt, 'contractVersion'> & {
  contractVersion: 'ai-pdm.session-publication-receipt.v2'
  sessionsPreserved: true
}

export function parsePdmPublicationReceipt(value: unknown, command: PdmPublicationCommand): PdmPublicationReceipt {
  const row = value as PdmPublicationReceipt
  if (!row || typeof row !== 'object' || Array.isArray(row)
    || Object.keys(row).sort().join() !== 'appliedAt,contractVersion,digest,eventId,operationId,phase,receiptId,sessionsPreserved'
    || command.contractVersion !== 'jenfu.pdm-session-publication.v2'
    || row.contractVersion !== 'ai-pdm.session-publication-receipt.v2' || row.sessionsPreserved !== true
    || row.operationId !== command.operationId || row.eventId !== command.eventId || row.phase !== command.phase
    || row.digest !== command.digest || typeof row.receiptId !== 'string' || !UUID.test(row.receiptId)
    || typeof row.appliedAt !== 'string' || !Number.isFinite(Date.parse(row.appliedAt))
    || new Date(row.appliedAt).toISOString() !== row.appliedAt) throw new Error('PDM_PUBLICATION_RECEIPT_INVALID')
  return row
}

// PDM impact intervals can split when roles change. Collapse adjacent equal
// account sets, preserving all starts, ends and gaps. Unproved changes revoke.
function accounts(value: unknown) {
  if (!Array.isArray(value) || !value.length) return null
  const result: unknown[][] = []
  for (const interval of value) {
    if (!Array.isArray(interval) || interval.length !== 4 || !Array.isArray(interval[2]) || !Array.isArray(interval[3])) return null
    const [from, to, identities] = interval
    const prior = result.at(-1)
    if (prior && prior[1] === from && JSON.stringify(prior[2]) === JSON.stringify(identities)) prior[1] = to
    else result.push([from, to, identities])
  }
  return result.some(interval => (interval[2] as unknown[]).length) ? JSON.stringify(result) : null
}

export function ordinaryPdmImpact(changes: ReadonlyArray<readonly [string, unknown, unknown]>) {
  return changes.length > 0 && changes.every(([, before, after]) => {
    const previous = accounts(before)
    return previous !== null && previous === accounts(after)
  })
}
