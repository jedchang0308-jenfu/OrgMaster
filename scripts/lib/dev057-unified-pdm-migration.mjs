import { CENTRAL_EMPLOYEE_ENTRY } from './dev057-central-employee-entries.mjs'
import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertCentralEmployee088Entries, assertCentralEmployeeEntries, assertEmployeeQualificationReleaseAuthority } from './dev057-central-employee-migration.mjs'

export const UNIFIED_PDM_ENTRY = Object.freeze({
  order: 88, version: 'dev057-orgmaster-090', path: 'db/migrations/090_dev057_unified_pdm_qualification.sql',
  sourceSha256: '9e53da24dbfa193b8c4fbc20a24573b96115c6da157fbf3dc74e358be4f4cb93',
  appliedSha256: 'dd6cda1cf882b41f73a4e1acdc314d540cebe827de9666e329210deea859b00a',
})
export const UNIFIED_PDM_MODE = 'DEV057_UNIFIED_PDM_QUALIFICATION_APPEND'
export const UNIFIED_PDM_SLICE = '057-UNIFIED-PDM-QUALIFICATION'
export const UNIFIED_PDM_REMEDIATION = Object.freeze({
  kind: 'UNIFIED_PDM_QUALIFICATION', migrationEntries: Object.freeze([CENTRAL_EMPLOYEE_ENTRY, UNIFIED_PDM_ENTRY]),
  contractVersion: 'orgmaster.principal-employee-relationship.v1',
  prerequisiteContractVersion: 'ai-pdm.principal-login-state.v1',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const identity = ({ order, version, path, sourceSha256, appliedSha256 }) => ({ order, version, path, sourceSha256, appliedSha256 })

export function assertUnifiedPdmEntries(entries) {
  if (entries?.length !== UNIFIED_PDM_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertCentralEmployeeEntries(entries.slice(0, -1))
  if (canonicalize(identity(entries.at(-1))) !== canonicalize(UNIFIED_PDM_ENTRY)) fail('UNIFIED_PDM_MIGRATION_SET_INVALID')
  return entries
}

export function assertUnifiedPdmAppend(before, after) {
  if (before?.entries?.length === 86) assertCentralEmployee088Entries(before.entries)
  else assertCentralEmployeeEntries(before?.entries)
  assertUnifiedPdmEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
    || canonicalize(before.entries) !== canonicalize(after.entries.slice(0, before.entries.length))) fail('UNIFIED_PDM_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: after.entries.length - before.entries.length, migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertUnifiedPdmReleaseAuthority(readiness, authorization, intent = null) {
  return assertEmployeeQualificationReleaseAuthority(readiness, authorization, intent, {
    slice: UNIFIED_PDM_SLICE, remediation: UNIFIED_PDM_REMEDIATION, releaseMode: UNIFIED_PDM_MODE,
  })
}
