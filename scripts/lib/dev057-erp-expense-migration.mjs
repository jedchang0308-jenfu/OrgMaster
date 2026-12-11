import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertUnifiedPdmEntries } from './dev057-unified-pdm-migration.mjs'
import { assertProjetSigninEntries, assertCurrentOrgmasterMigrationEntries } from './dev057-projet-signin-migration.mjs'

export const ERP_EXPENSE_MODE = 'DEV057_ERP_EXPENSE_APPEND'
export const ERP_EXPENSE_SLICE = '057-ERP-EXPENSE'
export const ERP_EXPENSE_ENTRIES = Object.freeze([
  {
    "order": 91,
    "version": "dev057-orgmaster-094",
    "path": "db/migrations/094_dev057_erp_expense_authority.sql",
    "sourceSha256": "8b7d3940eb1c7e3e59da5b3249f22d59b34d53d1749723e65b9977dacc036467",
    "appliedSha256": "de0507f1695478d35bcd18092664d46784b712517e7ed39681e4f5a254651c91"
  },
  {
    "order": 92,
    "version": "dev057-orgmaster-095",
    "path": "db/migrations/095_dev057_erp_administration_catalog.sql",
    "sourceSha256": "e63e5eb9cfc50bbb97230a28801f97f3afe36fa51700003d4c1f7575d845bb41",
    "appliedSha256": "fc0bad5caf5bd86c96c361a8359c580e93d558af7d2982d17bd9243d11d37bac"
  }
].map(Object.freeze))
export const ERP_EXPENSE_ENTRY = ERP_EXPENSE_ENTRIES.at(-1)
export const ERP_EXPENSE_REMEDIATION = Object.freeze({
  kind: 'ERP_EXPENSE_ASSIGNMENT_AUTHORITY',
  migrationEntries: Object.freeze([{"order": 89, "version": "dev057-orgmaster-092", "path": "db/migrations/092_dev057_projet_scoped_principal_admission.sql", "sourceSha256": "a0d0d8e62d3fc3c0620f3ffdb1d2a2007f8050afe50e06d547bc8852d8c9ba3a", "appliedSha256": "196795b437f3c0d40475ca95e85f7cbf46607b14f9b38730ad0d4405bf50d931"}, {"order": 90, "version": "dev057-orgmaster-093", "path": "db/migrations/093_dev057_scoped_employee_relationship_deadlines.sql", "sourceSha256": "68f16f0dbfd9fd108593037fbab568d9bc0cb8f64a3d6c158c64a89959b5bfab", "appliedSha256": "efa8c0aff48b6e6c6c04f77a4bd1e0935a7edc3bafb15241f74d8ef47ce4875e"}].concat(ERP_EXPENSE_ENTRIES)),
  contractVersion: 'orgmaster.erp-session-authority.v1',
})

function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (left, right) => canonicalize(left) === canonicalize(right)
function identity({ order, version, path, sourceSha256, appliedSha256 }) {
  return { order, version, path, sourceSha256, appliedSha256 }
}

export function assertErpExpenseEntries(entries) {
  if (!Array.isArray(entries) || entries.length !== ERP_EXPENSE_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertCurrentOrgmasterMigrationEntries(entries.slice(0, 90))
  if (!same(entries.slice(90).map(identity), ERP_EXPENSE_ENTRIES)) fail('ERP_EXPENSE_MIGRATION_SET_INVALID')
  return entries
}

export function assertErpExpenseAppend(before, after) {
  const count = before?.entries?.length
  if (count === 88) assertUnifiedPdmEntries(before.entries)
  else if (count === 89) assertProjetSigninEntries(before.entries)
  else if (count === 90) assertCurrentOrgmasterMigrationEntries(before.entries)
  else fail('ERP_EXPENSE_APPEND_INVALID')
  assertErpExpenseEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || !same(inputs(before), inputs(after)) ||
      !same(before.entries, after.entries.slice(0, count))) fail('ERP_EXPENSE_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: after.entries.length - count,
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
