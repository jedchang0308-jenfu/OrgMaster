import {readFileSync} from 'node:fs'
import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { GOVERNANCE_READ_ENTRY, assertGovernanceReadEntries } from './dev057-governance-read-migration.mjs'

const fail = code => { throw Object.assign(new Error(code), { code }) }
const same = (a,b) => canonicalize(a) === canonicalize(b)
const identity = ({order,version,path,sourceSha256,appliedSha256}) => ({order,version,path,sourceSha256,appliedSha256})

export const LOGIN_PERFORMANCE_MODE = 'DEV057_LOGIN_PERFORMANCE_APPEND'
export const LOGIN_PERFORMANCE_SLICE = '057-LOGIN-PERFORMANCE'
// The already RELEASED 096–110 generation is a sealed 105-entry predecessor.
export const LOGIN_PERFORMANCE_BASELINE_COUNT = 105
// Only completed generations may be reconstructed as baselines. Intermediate
// counts are valid solely as a verified prefix during the matching append.
export const LOGIN_RELEASED_COUNTS = Object.freeze([107,109])
export const LOGIN_APPEND_START = LOGIN_RELEASED_COUNTS.at(-1)
const manifest = JSON.parse(readFileSync(new URL('../../config/release/dev040-orgmaster-independent-production-v3.json',import.meta.url),'utf8'))
export const LOGIN_PERFORMANCE_ENTRIES = Object.freeze(manifest.migrations.entries.slice(LOGIN_PERFORMANCE_BASELINE_COUNT,116).map(Object.freeze))
export const LOGIN_PERFORMANCE_ENTRY = LOGIN_PERFORMANCE_ENTRIES.at(-1)
// Legacy migration modules also import this module. Derive the immutable
// range without invoking predecessor code until the caller validates a plan.
const plan = appendRange(manifest.migrations.entries.slice(0,116),LOGIN_APPEND_START,LOGIN_PERFORMANCE_ENTRY.order)
export const LOGIN_PERFORMANCE_PENDING = Object.freeze(plan.pending)
export const LOGIN_LEDGER_COUNTS = Object.freeze(plan.allowedExistingLedgerCounts)

// Preserve the seal on the previously reviewed 111–114 bytes. The new
// suffix is bound by the reviewed source profile and the runner artifact.
if (sha256(canonicalize(LOGIN_PERFORMANCE_ENTRIES.slice(0,4))) !== 'ab691699e04e6f71f132c4be2321d1528f2ed0c85e4249c5d9de33a4e6c0cb82'
    || !LOGIN_PERFORMANCE_PENDING.length || LOGIN_PERFORMANCE_ENTRIES.some((row,index) =>
      row.order !== LOGIN_PERFORMANCE_BASELINE_COUNT+index+1
      || !/^db\/migrations\/\d{3}_dev057_[a-z0-9_]+\.sql$/u.test(row.path)
      || index>0 && row.path.slice(14,17)<=LOGIN_PERFORMANCE_ENTRIES[index-1].path.slice(14,17)
      || row.version !== 'dev057-orgmaster-'+row.path.slice(14,17)
      || !/^[a-f0-9]{64}$/u.test(row.sourceSha256) || !/^[a-f0-9]{64}$/u.test(row.appliedSha256))) {
  throw new Error('LOGIN_PERFORMANCE_MIGRATION_SET_INVALID')
}

function appendRange(entries,from,to) {
  if (!Array.isArray(entries) || !Number.isSafeInteger(from) || !Number.isSafeInteger(to)
      || !LOGIN_RELEASED_COUNTS.includes(from)
      || [...LOGIN_RELEASED_COUNTS,LOGIN_PERFORMANCE_ENTRY.order][LOGIN_RELEASED_COUNTS.indexOf(from)+1]!==to
      || from>=to || to!==entries.length || entries.some((entry,i)=>entry.order!==i+1)) {
    fail('LOGIN_PERFORMANCE_APPEND_INVALID')
  }
  return {pending:entries.slice(from),allowedExistingLedgerCounts:Array.from({length:to-from+1},(_,i)=>from+i)}
}
export function reviewedAppendPlan(entries,from,to) {
  const range = appendRange(entries,from,to)
  verifyEntries(entries,to)
  return range
}
export const LOGIN_PERFORMANCE_REMEDIATION = Object.freeze({
  kind: 'LOGIN_READ_PERFORMANCE', migrationEntries: LOGIN_PERFORMANCE_PENDING,
  contractVersion: 'orgmaster.login-read.v1',
})
export function assertLoginPerformanceEntries(entries) {
  return verifyEntries(entries, LOGIN_PERFORMANCE_ENTRY.order)
}
export function assertPriorLoginEntries(entries) {
  if (!LOGIN_RELEASED_COUNTS.includes(entries?.length)) fail('LOGIN_PERFORMANCE_MIGRATION_SET_INVALID')
  return verifyEntries(entries,entries.length)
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
  if (before?.entries?.length !== LOGIN_APPEND_START) fail('LOGIN_PERFORMANCE_APPEND_INVALID')
  reviewedAppendPlan(after?.entries,LOGIN_APPEND_START,LOGIN_PERFORMANCE_ENTRY.order)
  const inputs = ({sourceRevision,manifestSha256,entries,...rest}) => rest
  if (before.baselineCount !== 10 || !same(inputs(before),inputs(after))
    || !same(before.entries,after.entries.slice(0,LOGIN_APPEND_START))) fail('LOGIN_PERFORMANCE_APPEND_INVALID')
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
