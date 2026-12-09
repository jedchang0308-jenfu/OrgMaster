import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertCentralEmployeeEntries } from './dev057-central-employee-migration.mjs'

export const ERP_EXPENSE_MODE = 'DEV057_ERP_EXPENSE_APPEND'
export const ERP_EXPENSE_SLICE = '057-ERP-EXPENSE'
export const ERP_EXPENSE_ENTRY = Object.freeze({
  order: 88, version: 'dev057-orgmaster-090', path: 'db/migrations/090_dev057_erp_expense_authority.sql',
  sourceSha256: '26cd8303009be13bdf6710659ca95a5e1f51476dedcd84c061aa50f14d7f9e22',
  appliedSha256: '0bb5c8def4531544af6ff23ea6175340c66e4ddba1cdf48da8ad0847686cdd65',
})
export const ERP_EXPENSE_REMEDIATION = Object.freeze({
  kind: 'ERP_EXPENSE_ASSIGNMENT_AUTHORITY', migrationEntries: Object.freeze([ERP_EXPENSE_ENTRY]),
  contractVersion: 'orgmaster.erp-session-authority.v1',
})

function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (left, right) => canonicalize(left) === canonicalize(right)
function identity({ order, version, path, sourceSha256, appliedSha256 }) {
  return { order, version, path, sourceSha256, appliedSha256 }
}

export function assertErpExpenseEntries(entries) {
  if (!Array.isArray(entries) || entries.length !== ERP_EXPENSE_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertCentralEmployeeEntries(entries.slice(0, -1))
  if (!same(identity(entries.at(-1)), ERP_EXPENSE_ENTRY)) fail('ERP_EXPENSE_MIGRATION_SET_INVALID')
  return entries
}

export function assertErpExpenseAppend(before, after) {
  assertCentralEmployeeEntries(before?.entries)
  assertErpExpenseEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || !same(inputs(before), inputs(after)) ||
      !same(before.entries, after.entries.slice(0, -1))) fail('ERP_EXPENSE_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1,
    migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertErpExpenseReleaseAuthority(readiness, authorization, intent = null) {
  const deny = () => fail('ERP_EXPENSE_AUTHORITY_INVALID')
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' ||
      authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' ||
      authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION') deny()
  for (const row of [readiness, authorization]) {
    if (row.ownerApplicationId !== 'orgmaster' || row.devId !== 'DEV-057' || row.slice !== ERP_EXPENSE_SLICE ||
        !same(row.remediation, ERP_EXPENSE_REMEDIATION) || row.appArtifactReuse) deny()
    if (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId ||
        !intent.baselineIntentRef || !same(row.baselineIntentRef, intent.baselineIntentRef))) deny()
  }
  const tool = readiness.toolRotationRef ?? null
  if (!same(tool, authorization.toolRotationRef ?? null)) deny()
  if (tool && (!intent || !same(tool, intent.infraReceiptRef) || Object.keys(tool).sort().join(',') !== 'sha256,uri' ||
      !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(tool.uri ?? '') ||
      !/^[a-f0-9]{64}$/u.test(tool.sha256 ?? ''))) deny()
  return { releaseMode: ERP_EXPENSE_MODE, remediation: ERP_EXPENSE_REMEDIATION }
}
