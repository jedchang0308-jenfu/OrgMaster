import {canonicalize,sha256} from './dev012-production-migration-runner.mjs'
import {assertDev057UsersMigrationEntries} from './dev057-projed-users-migration.mjs'

// A separate reviewed owner forward, never an extension of PROJED_USERS.
export const FMS_PROJECTION_CURRENT = Object.freeze({order:71,version:'dev070-orgmaster-073',path:'db/migrations/073_dev070_fms_administrative_projection_current.sql',sourceSha256:'fc9e25f992cb89d33407529310bec66517954d253afde9a37cb9d782c5f905d4',appliedSha256:'a69451fc36c82d081dbbc4c171d5417cec41beb01e89d3fc8909372b47703e55'})
export function assertFmsProjectionCurrentEntries(entries) {
 if(!Array.isArray(entries)||![69,71].includes(entries.length))throw Object.assign(new Error('MIGRATION_SET_DRIFT'),{code:'MIGRATION_SET_DRIFT'})
 const prefix=entries.length-1
 assertDev057UsersMigrationEntries(entries.slice(0,prefix),prefix===68)
 const {order,version,path,sourceSha256,appliedSha256}=entries[prefix]
 if(canonicalize({order,version,path,sourceSha256,appliedSha256})!==canonicalize({...FMS_PROJECTION_CURRENT,order:entries.length}))throw new Error('FMS_PROJECTION_FORWARD_ENTRIES_INVALID')
 return entries
}
export const FMS_PROJECTION_CURRENT_RELEASE_MODE='DEV070_FMS_PROJECTION_CURRENT_APPEND'
export const FMS_PROJECTION_CURRENT_REMEDIATION=Object.freeze({kind:'FMS_ADMINISTRATIVE_PROJECTION_CURRENT',migrationEntries:Object.freeze([FMS_PROJECTION_CURRENT]),consumerApplicationId:'financial-management-system',contractVersion:'orgmaster.application-administrator-grants.v1'})
export function assertFmsProjectionCurrentAppend(before,after) {
 assertDev057UsersMigrationEntries(before?.entries);assertFmsProjectionCurrentEntries(after?.entries)
 const inputs=({sourceRevision,manifestSha256,entries,...rest})=>rest
 if(before.baselineCount!==10||canonicalize(inputs(before))!==canonicalize(inputs(after))||canonicalize(before.entries)!==canonicalize(after.entries.slice(0,70)))throw new Error('FMS_PROJECTION_FORWARD_APPEND_INVALID')
 const {sourceRevision,manifestSha256,...body}=after
 return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:1,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertFmsProjectionCurrentReleaseAuthority(readiness,authorization,intent=null) {
 return assertSingleForwardAuthority(readiness, authorization, intent, 'DEV-070', '070-FMS-PROJECTION-CURRENT',
   FMS_PROJECTION_CURRENT_REMEDIATION, FMS_PROJECTION_CURRENT_RELEASE_MODE)
}
function assertSingleForwardAuthority(readiness,authorization,intent,devId,slice,remediation,releaseMode) {
 const toolRef=readiness?.toolRotationRef??null
 if(readiness?.schemaVersion!=='orgmaster.routine-release-readiness.v1'||authorization?.schemaVersion!=='orgmaster.routine-release-authorization.v1'||authorization.authorizationBasis!=='OPERATOR_INVOKED_DEPLOY_PRODUCTION'
  ||[readiness,authorization].some(value=>value.ownerApplicationId!=='orgmaster'||value.devId!==devId||value.slice!==slice||canonicalize(value.remediation)!==canonicalize(remediation)||value.appArtifactReuse||value.schemaPredecessorRef!==undefined
   ||intent&&(value.sourceRevision!==intent.sourceRevision||value.releaseId!==intent.releaseId||!intent.baselineIntentRef||canonicalize(value.baselineIntentRef)!==canonicalize(intent.baselineIntentRef)))
  ||canonicalize(toolRef)!==canonicalize(authorization.toolRotationRef??null)
  ||toolRef&&(!intent||canonicalize(toolRef)!==canonicalize(intent.infraReceiptRef)||Object.keys(toolRef).sort().join(',')!=='sha256,uri'||!/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri??'')||!/^[a-f0-9]{64}$/u.test(toolRef.sha256??'')))throw new Error('FMS_PROJECTION_FORWARD_AUTHORITY_INVALID')
 return {releaseMode,remediation}
}
export const ADMIN_SCOPE_ENTRY = Object.freeze({
 order: 72, version: 'dev059-orgmaster-075', path: 'db/migrations/075_dev059_administration_lifecycle_application_scope.sql',
 sourceSha256: '8aaee34b6a0b54561520e79bca8132a5bdf190d3fb5ec5c7114552e8142dece4',
 appliedSha256: 'a7e62441b2c8875c92022c3efe22278b086c9a75e507740406c2b25d4aaf3542',
})
export const ADMIN_SCOPE_MODE = 'DEV059_ADMINISTRATION_LIFECYCLE_SCOPE_APPEND'
export const ADMIN_SCOPE_SLICE = '059-ADMINISTRATION-LIFECYCLE-SCOPE'
export const ADMIN_SCOPE_REMEDIATION = Object.freeze({
 kind: 'ADMINISTRATION_LIFECYCLE_APPLICATION_SCOPE', migrationEntries: Object.freeze([ADMIN_SCOPE_ENTRY]),
 contractVersion: 'orgmaster.principal-lifecycle.v2',
})
export function assertAdminScopeEntries(entries) {
 if (entries?.length !== ADMIN_SCOPE_ENTRY.order) throw new Error('MIGRATION_SET_DRIFT')
 assertFmsProjectionCurrentEntries(entries.slice(0,-1))
 const {order,version,path,sourceSha256,appliedSha256} = entries.at(-1)
 if (canonicalize({order,version,path,sourceSha256,appliedSha256}) !== canonicalize(ADMIN_SCOPE_ENTRY)) {
   throw new Error('ADMIN_SCOPE_MIGRATION_SET_INVALID')
 }
 return entries
}
export function assertAdminScopeAppend(before,after) {
 assertAdminScopeEntries(after?.entries)
 const inputs = ({sourceRevision,manifestSha256,entries,...rest}) => rest
 if (before?.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
   || canonicalize(before.entries) !== canonicalize(after.entries.slice(0,-1))) throw new Error('ADMIN_SCOPE_APPEND_INVALID')
 const {sourceRevision,manifestSha256,...body} = after
 return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:1,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertAdminScopeReleaseAuthority(readiness,authorization,intent=null) {
 return assertSingleForwardAuthority(readiness,authorization,intent,'DEV-059',ADMIN_SCOPE_SLICE,ADMIN_SCOPE_REMEDIATION,ADMIN_SCOPE_MODE)
}
export function buildFmsProjectionCurrentForward({predecessorEntries,sourceRevision,sqlBytes}) {
 assertDev057UsersMigrationEntries(predecessorEntries,predecessorEntries?.length===68)
 if(!/^[a-f0-9]{40}$/u.test(sourceRevision??'')||!Buffer.isBuffer(sqlBytes)||sqlBytes.includes(13)
  ||sha256(sqlBytes)!==FMS_PROJECTION_CURRENT.sourceSha256)throw new Error('FMS_PROJECTION_FORWARD_SOURCE_INVALID')
 // This exact migration's envelope is source pinned above. Avoid importing
 // the current-generation bundler back into its own manifest validator.
 const normalized=sqlBytes.toString('utf8'),envelope=/^(?<leading>(?:(?:--[^\n]*)?\n)*)BEGIN;\s*\n(?<body>[\s\S]*?)\nCOMMIT;\s*$/u.exec(normalized)
 if(!envelope)throw new Error('FMS_PROJECTION_FORWARD_APPLIED_INVALID')
 const sql=`${envelope.groups.leading}${envelope.groups.body}\n`
 if(sha256(sql)!==FMS_PROJECTION_CURRENT.appliedSha256)throw new Error('FMS_PROJECTION_FORWARD_APPLIED_INVALID')
 const entry={...FMS_PROJECTION_CURRENT,order:predecessorEntries.length+1,owner:'orgmaster',name:'dev070_fms_administrative_projection_current',sql}
 const body={format:'orgmaster.fms-administrative-projection-forward.v1',owner:'orgmaster',sourceRevision,
  predecessorEntriesSha256:sha256(canonicalize(predecessorEntries)),predecessorVersion:predecessorEntries.at(-1).version,
  ledger:'orgmaster_core.schema_migrations',entry}
 return Object.freeze({...body,manifestSha256:sha256(canonicalize(body))})
}

// Grease-Trap DEV-038: one explicit application qualification, default-off.
export const GREASE_TRAP_ENTRY = Object.freeze({"order":73,"version":"dev038-orgmaster-076","path":"db/migrations/076_dev038_grease_trap_qualification.sql","sourceSha256":"e91fe06cc723028b69782f375df8b714151ec8aa6b3c58d0ed5ca7bcd56e2c97","appliedSha256":"811dbc6e2b61646f6eeb3fbc0edf8555b0aec6b3f0a8a9ff1af0f91436c04d38"})
export const GREASE_TRAP_MODE = 'DEV038_GREASE_TRAP_QUALIFICATION_APPEND'
export const GREASE_TRAP_SLICE = '038-GREASE-TRAP-QUALIFICATION'
export const GREASE_TRAP_REMEDIATION = Object.freeze({kind:'GREASE_TRAP_QUALIFICATION',migrationEntries:Object.freeze([GREASE_TRAP_ENTRY]),consumerApplicationId:'grease-trap',contractVersion:'orgmaster.read-grease-trap-grant.v1'})
export function assertGreaseTrapEntries(entries){
 if(entries?.length!==GREASE_TRAP_ENTRY.order)throw new Error('MIGRATION_SET_DRIFT')
 assertAdminScopeEntries(entries.slice(0,-1))
 const {order,version,path,sourceSha256,appliedSha256}=entries.at(-1)
 if(canonicalize({order,version,path,sourceSha256,appliedSha256})!==canonicalize(GREASE_TRAP_ENTRY))throw new Error('GREASE_TRAP_MIGRATION_SET_INVALID')
 return entries
}
export function assertGreaseTrapAppend(before,after){
 assertAdminScopeEntries(before?.entries);assertGreaseTrapEntries(after?.entries)
 const inputs=({sourceRevision,manifestSha256,entries,...rest})=>rest
 if(before.baselineCount!==10||canonicalize(inputs(before))!==canonicalize(inputs(after))||canonicalize(before.entries)!==canonicalize(after.entries.slice(0,-1)))throw new Error('GREASE_TRAP_APPEND_INVALID')
 const {sourceRevision,manifestSha256,...body}=after
 return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:1,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertGreaseTrapReleaseAuthority(readiness,authorization,intent=null){return assertSingleForwardAuthority(readiness,authorization,intent,'DEV-038',GREASE_TRAP_SLICE,GREASE_TRAP_REMEDIATION,GREASE_TRAP_MODE)}

export const FULL_ACCESS_ENTRY = Object.freeze({
  "order": 74,
  "version": "dev070-orgmaster-077",
  "path": "db/migrations/077_dev070_full_application_admin.sql",
  "sourceSha256": "6a6be4f79c566a85cb6da2080e23c8bd9d2154c2b4827ddfb97f8d478bcc12dd",
  "appliedSha256": "d4f3599a336fdfd93119b9346223e486bc7f4c2e52f057f6a6364ab0433dd1da"
})
export const FULL_ACCESS_MODE = 'DEV070_FULL_APPLICATION_ADMIN_APPEND'
export const FULL_ACCESS_SLICE = '070-FULL-APPLICATION-ADMIN'
export const FULL_ACCESS_REMEDIATION = Object.freeze({
  kind: 'FULL_APPLICATION_ADMIN', migrationEntries: Object.freeze([FULL_ACCESS_ENTRY]), contractVersion: 'orgmaster.administrative-definitions.v3',
})
export function assertFullAccessEntries(entries) {
  if (entries?.length !== FULL_ACCESS_ENTRY.order) throw new Error('MIGRATION_SET_DRIFT')
  assertGreaseTrapEntries(entries.slice(0,-1))
  const {order,version,path,sourceSha256,appliedSha256} = entries.at(-1)
  if (canonicalize({order,version,path,sourceSha256,appliedSha256}) !== canonicalize(FULL_ACCESS_ENTRY)) throw new Error('FULL_ACCESS_MIGRATION_SET_INVALID')
  return entries
}
export function assertFullAccessAppend(before,after) {
  assertGreaseTrapEntries(before?.entries)
  assertFullAccessEntries(after?.entries)
  const inputs = ({sourceRevision,manifestSha256,entries,...rest}) => rest
  if (before.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
    || canonicalize(before.entries) !== canonicalize(after.entries.slice(0,-1))) throw new Error('FULL_ACCESS_APPEND_INVALID')
  const {sourceRevision,manifestSha256,...body} = after
  return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:1,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertFullAccessReleaseAuthority(readiness,authorization,intent=null) {
  return assertSingleForwardAuthority(readiness,authorization,intent,'DEV-070',FULL_ACCESS_SLICE,FULL_ACCESS_REMEDIATION,FULL_ACCESS_MODE)
}
