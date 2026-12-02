import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertGreaseAdminEntries } from './dev038-grease-admin-migration.mjs'

export const GOVERNANCE_UPDATE_ENTRIES = Object.freeze([
  {
    "order": 77,
    "version": "dev070-orgmaster-080",
    "path": "db/migrations/080_dev070_administration_session_lifetime.sql",
    "sourceSha256": "6195a3f5522bf0694de86b596c16027cf35ce794a295a76b3c62e0da2f1da0b7",
    "appliedSha256": "7bcd27eb3297a6139372fa2d5db9ae2e36b36defcde9d7619706a2d05d8697f6"
  },
  {
    "order": 78,
    "version": "dev070-orgmaster-081",
    "path": "db/migrations/081_dev070_grease_trap_change_log.sql",
    "sourceSha256": "925cfab3fd25dbb170dbfd899b7953a43f6dd6b459f3c11b58d99c37b824a26a",
    "appliedSha256": "dc3e04efa6a2e01ed8e323a293986f24c7807998451d2551fcde1d6406e873a8"
  }
])
export const GOVERNANCE_UPDATE_MODE = 'DEV070_GOVERNANCE_UPDATE_APPEND'
export const GOVERNANCE_UPDATE_SLICE = '070-GOVERNANCE-UPDATE'
export const GOVERNANCE_UPDATE_REMEDIATION = Object.freeze({
  kind: 'GOVERNANCE_UPDATE',
  migrationEntries: GOVERNANCE_UPDATE_ENTRIES,
  contractVersion: 'orgmaster.grease-trap-command.v1',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const identity = ({ order, version, path, sourceSha256, appliedSha256 }) =>
  ({ order, version, path, sourceSha256, appliedSha256 })

export function assertGovernanceUpdateEntries(entries) {
  if (entries?.length !== 78) fail('MIGRATION_SET_DRIFT')
  assertGreaseAdminEntries(entries.slice(0, -2))
  if (canonicalize(entries.slice(-2).map(identity)) !== canonicalize(GOVERNANCE_UPDATE_ENTRIES))
    fail('GOVERNANCE_UPDATE_MIGRATION_SET_INVALID')
  return entries
}

export function assertGovernanceUpdateAppend(before, after) {
  assertGreaseAdminEntries(before?.entries)
  assertGovernanceUpdateEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
    || canonicalize(before.entries) !== canonicalize(after.entries.slice(0, -2)))
    fail('GOVERNANCE_UPDATE_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 2,
    migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertGovernanceUpdateReleaseAuthority(readiness, authorization, intent = null) {
  const same = (a, b) => canonicalize(a) === canonicalize(b)
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || [readiness, authorization].some(row => row.ownerApplicationId !== 'orgmaster'
      || row.devId !== 'DEV-070' || row.slice !== GOVERNANCE_UPDATE_SLICE
      || !same(row.remediation, GOVERNANCE_UPDATE_REMEDIATION) || row.appArtifactReuse
      || (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId
        || !intent.baselineIntentRef || !same(row.baselineIntentRef, intent.baselineIntentRef)))))
    fail('GOVERNANCE_UPDATE_AUTHORITY_INVALID')
  const toolRef = readiness.toolRotationRef ?? null
  if (!same(toolRef, authorization.toolRotationRef ?? null)
    || (toolRef && (!intent || !same(toolRef, intent.infraReceiptRef)
      || Object.keys(toolRef).sort().join(',') !== 'sha256,uri'
      || !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri ?? '')
      || !/^[a-f0-9]{64}$/u.test(toolRef.sha256 ?? '')))) fail('GOVERNANCE_UPDATE_AUTHORITY_INVALID')
  return { releaseMode: GOVERNANCE_UPDATE_MODE, remediation: GOVERNANCE_UPDATE_REMEDIATION }
}
