import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertErpExpenseEntries } from './dev057-erp-expense-migration.mjs'

export const PROJET_NAME_MODE = 'DEV057_PROJET_NAME_APPEND'
export const PROJET_NAME_SLICE = '057-PROJET-NAME'
export const PROJET_NAME_ENTRY = Object.freeze({
  order: 134, version: 'dev057-orgmaster-137', path: 'db/migrations/137_projed_employee_name.sql',
  sourceSha256: '15d1095cf2f03507db32bb4f4860369cd48e61e7639de325ced313f6d012b331',
  appliedSha256: 'efe715be77fcf46c73b9b9b39ec17a17ebe3bb738062ddaf39ef5516936d1928',
})
export const PROJET_NAME_REMEDIATION = Object.freeze({
  kind: 'PROJET_EMPLOYEE_NAME', migrationEntries: [PROJET_NAME_ENTRY],
  contractVersion: 'orgmaster.projed-employee-name.v1',
})
function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (left, right) => canonicalize(left) === canonicalize(right)
function identity({ order, version, path, sourceSha256, appliedSha256 }) {
  return { order, version, path, sourceSha256, appliedSha256 }
}


export function assertProjetNameEntries(entries) {
  if (entries?.length !== 134 || !same(identity(entries[133]), PROJET_NAME_ENTRY)) fail('MIGRATION_SET_DRIFT')
  assertErpExpenseEntries(entries.slice(0,133))
}

export function assertProjetNameAppend(before, after) {
  const count = before?.entries?.length
  if (count !== 133) fail('PROJET_NAME_APPEND_INVALID')
  assertErpExpenseEntries(before.entries)
  assertProjetNameEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || !same(inputs(before), inputs(after)) ||
      !same(before.entries, after.entries.slice(0, count))) fail('PROJET_NAME_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: after.entries.length - count,
    migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertProjetNameReleaseAuthority(readiness, authorization, intent = null) {
  const deny = () => fail('PROJET_NAME_AUTHORITY_INVALID')
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' ||
      authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' ||
      authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION') deny()
  for (const row of [readiness, authorization]) {
    if (row.ownerApplicationId !== 'orgmaster' || row.devId !== 'DEV-057' || row.slice !== PROJET_NAME_SLICE ||
        !same(row.remediation, PROJET_NAME_REMEDIATION) || row.appArtifactReuse) deny()
    if (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId ||
        !intent.baselineIntentRef || !same(row.baselineIntentRef, intent.baselineIntentRef))) deny()
  }
  const tool = readiness.toolRotationRef ?? null
  if (!same(tool, authorization.toolRotationRef ?? null)) deny()
  if (tool && (!intent || !same(tool, intent.infraReceiptRef) || Object.keys(tool).sort().join(',') !== 'sha256,uri' ||
      !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(tool.uri ?? '') ||
      !/^[a-f0-9]{64}$/u.test(tool.sha256 ?? ''))) deny()
  return { releaseMode: PROJET_NAME_MODE, remediation: PROJET_NAME_REMEDIATION }
}
