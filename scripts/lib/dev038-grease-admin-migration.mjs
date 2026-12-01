import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertCanonicalWriteEntries } from './dev070-canonical-write-migration.mjs'

export const GREASE_ADMIN_ENTRY = Object.freeze({
  "order": 76,
  "version": "dev038-orgmaster-079",
  "path": "db/migrations/079_dev038_grease_trap_administrator.sql",
  "sourceSha256": "e913d7ccbacf8ee02b4a3bdc53cd373682267020740c5465e7a76199d37cd6cb",
  "appliedSha256": "a635e7b846c6e912679b7c80582b6ef533557985d933050ed79ed90559f758b8"
})
export const GREASE_ADMIN_MODE = 'DEV038_GREASE_TRAP_ADMINISTRATOR_APPEND'
export const GREASE_ADMIN_SLICE = '038-GREASE-TRAP-ADMINISTRATOR'
export const GREASE_ADMIN_REMEDIATION = Object.freeze({
  kind: 'GREASE_TRAP_ADMINISTRATOR',
  migrationEntries: Object.freeze([GREASE_ADMIN_ENTRY]),
  contractVersion: 'orgmaster.grease-trap-command.v1',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const identity = ({ order, version, path, sourceSha256, appliedSha256 }) =>
  ({ order, version, path, sourceSha256, appliedSha256 })

export function assertGreaseAdminEntries(entries) {
  if (entries?.length !== GREASE_ADMIN_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertCanonicalWriteEntries(entries.slice(0, -1))
  if (canonicalize(identity(entries.at(-1))) !== canonicalize(GREASE_ADMIN_ENTRY))
    fail('GREASE_ADMIN_MIGRATION_SET_INVALID')
  return entries
}

export function assertGreaseAdminAppend(before, after) {
  assertCanonicalWriteEntries(before?.entries)
  assertGreaseAdminEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
    || canonicalize(before.entries) !== canonicalize(after.entries.slice(0, -1)))
    fail('GREASE_ADMIN_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1,
    migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertGreaseAdminReleaseAuthority(readiness, authorization, intent = null) {
  const same = (a, b) => canonicalize(a) === canonicalize(b)
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || [readiness, authorization].some(row => row.ownerApplicationId !== 'orgmaster'
      || row.devId !== 'DEV-038' || row.slice !== GREASE_ADMIN_SLICE
      || !same(row.remediation, GREASE_ADMIN_REMEDIATION) || row.appArtifactReuse
      || (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId
        || !intent.baselineIntentRef || !same(row.baselineIntentRef, intent.baselineIntentRef)))))
    fail('GREASE_ADMIN_AUTHORITY_INVALID')
  const toolRef = readiness.toolRotationRef ?? null
  if (!same(toolRef, authorization.toolRotationRef ?? null)
    || (toolRef && (!intent || !same(toolRef, intent.infraReceiptRef)
      || Object.keys(toolRef).sort().join(',') !== 'sha256,uri'
      || !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri ?? '')
      || !/^[a-f0-9]{64}$/u.test(toolRef.sha256 ?? '')))) fail('GREASE_ADMIN_AUTHORITY_INVALID')
  return { releaseMode: GREASE_ADMIN_MODE, remediation: GREASE_ADMIN_REMEDIATION }
}
