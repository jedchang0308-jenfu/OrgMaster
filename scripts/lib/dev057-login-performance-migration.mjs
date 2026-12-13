import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { GOVERNANCE_READ_ENTRY, assertGovernanceReadEntries } from './dev057-governance-read-migration.mjs'

export const LOGIN_PERFORMANCE_MODE = 'DEV057_LOGIN_PERFORMANCE_APPEND'
export const LOGIN_PERFORMANCE_SLICE = '057-LOGIN-PERFORMANCE'
// The already RELEASED 096–110 generation is a sealed 105-entry predecessor.
export const LOGIN_PERFORMANCE_BASELINE_COUNT = 105
export const LOGIN_PERFORMANCE_ENTRIES = Object.freeze([
  { order: 106, version: 'dev057-orgmaster-111', path: 'db/migrations/111_dev057_scoped_session_principal.sql',
    sourceSha256: '8a2e530d8e3768b572ec1c907b298d81ea9fe0dcc6f3b6cb9213d3baf17d91f2',
    appliedSha256: '149605612d8eae5204f4d3ffe2fe811b1ce429960c81efdf3accaa79e11a4ad9' },
  { order: 107, version: 'dev057-orgmaster-112', path: 'db/migrations/112_dev057_directory_orgmaster_qualification.sql',
    sourceSha256: '1f2b6481525769cfd66aa62b75d9aa3fe634f3bc717fdce67a9e6d496f85d347',
    appliedSha256: 'bf24b59372c0e1db60f5fa4e2690749da779306490e72d28c6f71fe3b55890fa' },
  { order: 108, version: 'dev057-orgmaster-113', path: 'db/migrations/113_dev057_login_statement_reuse.sql',
    sourceSha256: '4fb1b621cb4bcae1dfd185895ba5c6d3dcb9f38e19590e85675f554339d5ee4e',
    appliedSha256: 'aebc90f977051469910162f7b9d4509331638dd9a069066d176d9434fb082ab6' },
  { order: 109, version: 'dev057-orgmaster-114', path: 'db/migrations/114_dev057_directory_login_inputs.sql',
    sourceSha256: 'bf8736956413115e9c033a832330d8ba3d89606fce25e71a2f2a2685de9ba148',
    appliedSha256: '906a3e4571bf508423fe917bb38fd18a11523c3a75309dd689a9f8dab3d62abf' },
].map(Object.freeze))
export const LOGIN_PERFORMANCE_ENTRY = LOGIN_PERFORMANCE_ENTRIES.at(-1)
export const LOGIN_PERFORMANCE_PENDING = Object.freeze(LOGIN_PERFORMANCE_ENTRIES.filter(entry=>entry.order>107))
export const LOGIN_PERFORMANCE_REMEDIATION = Object.freeze({
  kind: 'LOGIN_READ_PERFORMANCE', migrationEntries: LOGIN_PERFORMANCE_PENDING,
  contractVersion: 'orgmaster.login-read.v1',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const same = (a,b) => canonicalize(a) === canonicalize(b)
const identity = ({order,version,path,sourceSha256,appliedSha256}) => ({order,version,path,sourceSha256,appliedSha256})

export function assertLoginPerformanceEntries(entries) {
  return verifyEntries(entries, LOGIN_PERFORMANCE_ENTRY.order)
}
export function assertPriorLoginEntries(entries) {
  return verifyEntries(entries, 107)
}
function verifyEntries(entries, count) {
  if (GOVERNANCE_READ_ENTRY.order !== LOGIN_PERFORMANCE_BASELINE_COUNT
    || !Array.isArray(entries) || entries.length !== count) fail('LOGIN_PERFORMANCE_MIGRATION_SET_INVALID')
  assertGovernanceReadEntries(entries.slice(0, LOGIN_PERFORMANCE_BASELINE_COUNT))
  if (!same(entries.slice(LOGIN_PERFORMANCE_BASELINE_COUNT).map(identity), LOGIN_PERFORMANCE_ENTRIES.slice(0,count-LOGIN_PERFORMANCE_BASELINE_COUNT))
    || entries.slice(LOGIN_PERFORMANCE_BASELINE_COUNT).some(entry => entry.name != null
      && entry.name !== entry.path.split('/').at(-1).replace(/^\d{3}_/u,'').replace(/\.sql$/u,''))) fail('LOGIN_PERFORMANCE_MIGRATION_SET_INVALID')
  return entries
}

export function assertLoginPerformanceAppend(before,after) {
  if (before?.entries?.length !== 107) fail('LOGIN_PERFORMANCE_APPEND_INVALID')
  assertLoginPerformanceEntries(after?.entries)
  const inputs = ({sourceRevision,manifestSha256,entries,...rest}) => rest
  if (before.baselineCount !== 10 || !same(inputs(before),inputs(after))
    || !same(before.entries,after.entries.slice(0,107))) fail('LOGIN_PERFORMANCE_APPEND_INVALID')
  const {sourceRevision,manifestSha256,...body}=after
  return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:LOGIN_PERFORMANCE_PENDING.length,migrationInputsSha256:sha256(canonicalize(body))}
}

export function assertLoginPerformanceReleaseAuthority(readiness,authorization,intent=null) {
  const deny=()=>fail('LOGIN_PERFORMANCE_AUTHORITY_INVALID')
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION') deny()
  for (const row of [readiness,authorization]) {
    if (row.ownerApplicationId !== 'orgmaster' || row.devId !== 'DEV-057' || row.slice !== LOGIN_PERFORMANCE_SLICE
      || !same(row.remediation,LOGIN_PERFORMANCE_REMEDIATION) || row.appArtifactReuse) deny()
    if (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId
      || !intent.baselineIntentRef || !same(row.baselineIntentRef,intent.baselineIntentRef))) deny()
  }
  const tool=readiness.toolRotationRef??null
  if (!same(tool,authorization.toolRotationRef??null)) deny()
  if (tool && (!intent || !same(tool,intent.infraReceiptRef) || Object.keys(tool).sort().join(',') !== 'sha256,uri'
    || !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(tool.uri??'')
    || !/^[a-f0-9]{64}$/u.test(tool.sha256??''))) deny()
  return {releaseMode:LOGIN_PERFORMANCE_MODE,remediation:LOGIN_PERFORMANCE_REMEDIATION}
}
