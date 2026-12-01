import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertFullAccessEntries } from './dev070-fms-projection-current-migration.mjs'

export const CANONICAL_WRITE_ENTRY = Object.freeze({
  order: 75,
  version: 'dev070-orgmaster-078',
  path: 'db/migrations/078_dev070_administration_canonical_write.sql',
  sourceSha256: 'dcc174cc536982e6f7d99d1c4b35d10debeae3426aa4ae60c50af02378bb23e4',
  appliedSha256: '8114298dc5db596aa63e4e7448fc9e83bbd5d3f7a2d2702aacaafbf0a421d09c',
})
export const CANONICAL_WRITE_MODE = 'DEV070_ADMINISTRATION_CANONICAL_WRITE_APPEND'
export const CANONICAL_WRITE_SLICE = '070-ADMINISTRATION-CANONICAL-WRITE'
export const CANONICAL_WRITE_REMEDIATION = Object.freeze({
  kind: 'ADMINISTRATION_CANONICAL_WRITE',
  migrationEntries: Object.freeze([CANONICAL_WRITE_ENTRY]),
  contractVersion: 'orgmaster.administration-policy.v1',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const identity = ({ order, version, path, sourceSha256, appliedSha256 }) =>
  ({ order, version, path, sourceSha256, appliedSha256 })

export function assertCanonicalWriteEntries(entries) {
  if (entries?.length !== CANONICAL_WRITE_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertFullAccessEntries(entries.slice(0, -1))
  if (canonicalize(identity(entries.at(-1))) !== canonicalize(CANONICAL_WRITE_ENTRY))
    fail('CANONICAL_WRITE_MIGRATION_SET_INVALID')
  return entries
}

export function assertCanonicalWriteAppend(before, after) {
  assertFullAccessEntries(before?.entries)
  assertCanonicalWriteEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
    || canonicalize(before.entries) !== canonicalize(after.entries.slice(0, -1)))
    fail('CANONICAL_WRITE_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1,
    migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertCanonicalWriteReleaseAuthority(readiness, authorization, intent = null) {
  const same = (a, b) => canonicalize(a) === canonicalize(b)
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || [readiness, authorization].some(row => row.ownerApplicationId !== 'orgmaster'
      || row.devId !== 'DEV-070' || row.slice !== CANONICAL_WRITE_SLICE
      || !same(row.remediation, CANONICAL_WRITE_REMEDIATION) || row.appArtifactReuse
      || (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId
        || !intent.baselineIntentRef || !same(row.baselineIntentRef, intent.baselineIntentRef)))))
    fail('CANONICAL_WRITE_AUTHORITY_INVALID')
  const toolRef = readiness.toolRotationRef ?? null
  if (!same(toolRef, authorization.toolRotationRef ?? null)
    || (toolRef && (!intent || !same(toolRef, intent.infraReceiptRef)
      || Object.keys(toolRef).sort().join(',') !== 'sha256,uri'
      || !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri ?? '')
      || !/^[a-f0-9]{64}$/u.test(toolRef.sha256 ?? '')))) fail('CANONICAL_WRITE_AUTHORITY_INVALID')
  return { releaseMode: CANONICAL_WRITE_MODE, remediation: CANONICAL_WRITE_REMEDIATION }
}
