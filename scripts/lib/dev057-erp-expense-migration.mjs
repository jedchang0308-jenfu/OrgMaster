import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertAiConnectionEntries } from './dev074-ai-connection-migration.mjs'

// ERP 094/095 were deferred. The version and SQL hashes stay immutable.
// Pin the complete post-123 predecessor. Never infer a new base from its length alone.
export const ERP_EXPENSE_BASELINE = 118
export const ERP_EXPENSE_MODE = 'DEV057_ERP_EXPENSE_APPEND'
export const ERP_EXPENSE_SLICE = '057-ERP-EXPENSE'
export const ERP_EXPENSE_ENTRIES = Object.freeze([
  {
    "order": 119,
    "version": "dev057-orgmaster-124",
    "path": "db/migrations/124_dev057_late_erp_portal_guard.sql",
    "sourceSha256": "d75f7dd432ba8c377309a9dc6fdc14220050b31b697be08d8dbccc93a296c029",
    "appliedSha256": "92c505dc60ed152413b364b85c465a6657731be5616b6061eefff387a53dbcc1"
  },
  {
    "order": 120,
    "version": "dev057-orgmaster-094",
    "path": "db/migrations/094_dev057_erp_expense_authority.sql",
    "sourceSha256": "8b7d3940eb1c7e3e59da5b3249f22d59b34d53d1749723e65b9977dacc036467",
    "appliedSha256": "de0507f1695478d35bcd18092664d46784b712517e7ed39681e4f5a254651c91"
  },
  {
    "order": 121,
    "version": "dev057-orgmaster-095",
    "path": "db/migrations/095_dev057_erp_administration_catalog.sql",
    "sourceSha256": "e63e5eb9cfc50bbb97230a28801f97f3afe36fa51700003d4c1f7575d845bb41",
    "appliedSha256": "fc0bad5caf5bd86c96c361a8359c580e93d558af7d2982d17bd9243d11d37bac"
  },
  {
    "order": 122,
    "version": "dev057-orgmaster-125",
    "path": "db/migrations/125_dev057_late_erp_portal_authority.sql",
    "sourceSha256": "270f553818e768061428ab52c0e98a0e79f036d929805f67d208f7a1fc3e4dc6",
    "appliedSha256": "b71af040c0a7202409b6b10a0dfd399cccadde1d4ab24f5851a3a98947db8ea8"
  },
  {
    "order": 123,
    "version": "dev057-orgmaster-126",
    "path": "db/migrations/126_dev057_erp_authority_reader.sql",
    "sourceSha256": "c0925a387b3d3c04343a02a6593ac1c38ecfea8c9cb958fe1cfe80502fc74a1f",
    "appliedSha256": "4a76830c3cc3f096fa59a92a656a07ed7558828b10cf332415f8bdf4a3ab387a"
  },
  {
    "order": 124,
    "version": "dev057-orgmaster-127",
    "path": "db/migrations/127_dev057_erp_explicit_applicant.sql",
    "sourceSha256": "3053de48ad6fb4f66bb4eb9ef256eab2d5ae2e98e3d57f338d1d7b39a67709e4",
    "appliedSha256": "96b08b8896ebbe1910f09bc93acbcc0bf266a8144a3e48abfecf080f3d00f41a"
  },
].map(Object.freeze))
export const ERP_EXPENSE_ENTRY = ERP_EXPENSE_ENTRIES.at(-1)
export const ERP_EXPENSE_REMEDIATION = Object.freeze({
  kind: 'ERP_EXPENSE_ASSIGNMENT_AUTHORITY',
  migrationEntries: ERP_EXPENSE_ENTRIES,
  contractVersion: 'orgmaster.erp-session-authority.v1',
})

function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (left, right) => canonicalize(left) === canonicalize(right)
function identity({ order, version, path, sourceSha256, appliedSha256 }) {
  return { order, version, path, sourceSha256, appliedSha256 }
}

export function assertErpExpenseEntries(entries) {
  if (!Array.isArray(entries) || entries.length !== ERP_EXPENSE_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertAiConnectionEntries(entries.slice(0, ERP_EXPENSE_BASELINE))
  if (!same(entries.slice(ERP_EXPENSE_BASELINE).map(identity), ERP_EXPENSE_ENTRIES)) fail('ERP_EXPENSE_MIGRATION_SET_INVALID')
  return entries
}

export function assertErpExpenseAppend(before, after) {
  const count = before?.entries?.length
  if (count !== 123) fail('ERP_EXPENSE_APPEND_INVALID')
  assertAiConnectionEntries(before.entries.slice(0, ERP_EXPENSE_BASELINE))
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
