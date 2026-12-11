import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertLocalSessionPolicyEntries } from './dev060-local-session-policy-migration.mjs'
import { assertEmployeeQualificationReleaseAuthority } from './dev057-central-employee-migration.mjs'
import { assertUnifiedPdmEntries } from './dev057-unified-pdm-migration.mjs'

export const PROJET_SIGNIN_ENTRY = Object.freeze({
  "order": 89,
  "version": "dev057-orgmaster-092",
  "path": "db/migrations/092_dev057_projet_scoped_principal_admission.sql",
  "sourceSha256": "a0d0d8e62d3fc3c0620f3ffdb1d2a2007f8050afe50e06d547bc8852d8c9ba3a",
  "appliedSha256": "196795b437f3c0d40475ca95e85f7cbf46607b14f9b38730ad0d4405bf50d931"
})
export const PROJET_SIGNIN_MODE = 'DEV057_PROJET_SIGNIN_APPEND'
export const PROJET_SIGNIN_SLICE = '057-PROJET-SIGNIN'
export const PROJET_SIGNIN_REMEDIATION = Object.freeze({
  kind: 'PROJET_SIGNIN', migrationEntries: Object.freeze([PROJET_SIGNIN_ENTRY]),
  contractVersion: 'orgmaster.projed-principal.v1',
  prerequisiteContractVersion: 'jenfu.platform.projed-principal-state.v1',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const identity = ({ order, version, path, sourceSha256, appliedSha256 }) => ({ order, version, path, sourceSha256, appliedSha256 })

export function assertProjetSigninEntries(entries) {
  if (entries?.length !== PROJET_SIGNIN_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertUnifiedPdmEntries(entries.slice(0,-1))
  if (canonicalize(identity(entries.at(-1))) !== canonicalize(PROJET_SIGNIN_ENTRY)) fail('PROJET_SIGNIN_MIGRATION_SET_INVALID')
  return entries
}

export function assertCurrentOrgmasterMigrationEntries(entries) {
  if (entries?.length !== 90) fail('MIGRATION_SET_DRIFT')
  assertLocalSessionPolicyEntries(entries.slice(0,-1))
  if (canonicalize(identity(entries.at(-1))) !== canonicalize({...PROJET_SIGNIN_ENTRY,order:90})) fail('PROJET_SIGNIN_MIGRATION_SET_INVALID')
  return entries
}

export function assertProjetSigninAppend(before, after) {
  assertUnifiedPdmEntries(before?.entries)
  assertProjetSigninEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
    || canonicalize(before.entries) !== canonicalize(after.entries.slice(0,-1))) fail('PROJET_SIGNIN_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertProjetSigninReleaseAuthority(readiness, authorization, intent = null) {
  return assertEmployeeQualificationReleaseAuthority(readiness, authorization, intent, {
    slice: PROJET_SIGNIN_SLICE, remediation: PROJET_SIGNIN_REMEDIATION, releaseMode: PROJET_SIGNIN_MODE,
  })
}
