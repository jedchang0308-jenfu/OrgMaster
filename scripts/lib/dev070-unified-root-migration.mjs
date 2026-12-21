import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertProjetNameEntries } from './dev057-projet-name-migration.mjs'

export const UNIFIED_ROOT_MODE = 'DEV070_UNIFIED_ROOT_APPEND'
export const UNIFIED_ROOT_SLICE = '070-UNIFIED-ROOT'
const ROOT_BASE_ENTRY = Object.freeze({
  order: 135, version: 'dev070-orgmaster-138', path: 'db/migrations/138_dev070_unified_platform_super_admin.sql',
  sourceSha256: '2990fd32bbfa4f515ee8c87fddfa97a50dff4e783fc307aff3063d14ac3e3b9b',
  appliedSha256: '474e6da8092ff0abb0844e325762fbc1cce1944e031ec94b17c1d445b3c1e796',
})
const ROOT_HANDOFF_ENTRY = Object.freeze({
  order: 136, version: 'dev070-orgmaster-139', path: 'db/migrations/139_dev070_pdm_session_erp_handoff.sql',
  sourceSha256: 'c22b20a1895516bc8dca681ab3912415d90c96277a694a66a41a64d48bdd7efa',
  appliedSha256: 'b49c024a12b70c584cf0aedbbb6791c20bc703a33b1607c493c7db8a193a1217',
})
const PUBLICATION_ENTRY = Object.freeze({
  order: 137, version: 'dev070-orgmaster-140', path: 'db/migrations/140_dev070_consistent_employee_publication.sql',
  sourceSha256: 'cf80fe38b441d654b95b16002a4ef86afa2dac3ddf8cb69baaab303b4ca9ab20',
  appliedSha256: 'c0b76657991b0f0f655360b77b599c886babeb9ee9cada671f0599393015ef64',
})
export const UNIFIED_ROOT_ENTRY = Object.freeze({
  order: 138, version: 'dev070-orgmaster-141', path: 'db/migrations/141_dev070_first_activation.sql',
  sourceSha256: 'e18fe914eed59d98362e21fb02503c0063efb782203870f58fb8ff14645e18c5',
  appliedSha256: '0bdb48364d3ae59a27c278a8fa9cf130e241ccf5c7db71ca461b8e5dd48862fc',
})
export const UNIFIED_ROOT_ENTRIES = Object.freeze([ROOT_BASE_ENTRY, ROOT_HANDOFF_ENTRY, PUBLICATION_ENTRY, UNIFIED_ROOT_ENTRY])
export const UNIFIED_ROOT_REMEDIATION = Object.freeze({
  kind: 'UNIFIED_ROOT', migrationEntries: UNIFIED_ROOT_ENTRIES,
  contractVersion: 'orgmaster.platform-super-admin.v1',
})
function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (left, right) => canonicalize(left) === canonicalize(right)
function identity({ order, version, path, sourceSha256, appliedSha256 }) {
  return { order, version, path, sourceSha256, appliedSha256 }
}


export function assertUnifiedRootEntries(entries) {
  if (entries?.length !== 138 || !same(entries.slice(134).map(identity), UNIFIED_ROOT_ENTRIES)) fail('MIGRATION_SET_DRIFT')
  assertProjetNameEntries(entries.slice(0,134))
}

export function assertUnifiedRootAppend(before, after) {
  const count = before?.entries?.length
  if (count !== 134) fail('UNIFIED_ROOT_APPEND_INVALID')
  assertProjetNameEntries(before.entries)
  assertUnifiedRootEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || !same(inputs(before), inputs(after)) ||
      !same(before.entries, after.entries.slice(0, count))) fail('UNIFIED_ROOT_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: after.entries.length - count,
    migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertUnifiedRootReleaseAuthority(readiness, authorization, intent = null) {
  const deny = () => fail('UNIFIED_ROOT_AUTHORITY_INVALID')
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' ||
      authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' ||
      authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION') deny()
  for (const row of [readiness, authorization]) {
    if (row.ownerApplicationId !== 'orgmaster' || row.devId !== 'DEV-070' || row.slice !== UNIFIED_ROOT_SLICE ||
        !same(row.remediation, UNIFIED_ROOT_REMEDIATION) || row.appArtifactReuse) deny()
    if (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId ||
        !intent.baselineIntentRef || !same(row.baselineIntentRef, intent.baselineIntentRef))) deny()
  }
  const tool = readiness.toolRotationRef ?? null
  if (!same(tool, authorization.toolRotationRef ?? null)) deny()
  if (tool && (!intent || !same(tool, intent.infraReceiptRef) || Object.keys(tool).sort().join(',') !== 'sha256,uri' ||
      !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(tool.uri ?? '') ||
      !/^[a-f0-9]{64}$/u.test(tool.sha256 ?? ''))) deny()
  return { releaseMode: UNIFIED_ROOT_MODE, remediation: UNIFIED_ROOT_REMEDIATION }
}
