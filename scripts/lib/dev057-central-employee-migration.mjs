import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertAppAdminFullEntries } from './dev070-app-admin-full-migration.mjs'

export const CENTRAL_EMPLOYEE_PREVIOUS_ENTRY = Object.freeze({"order":86,"version":"dev057-orgmaster-088","path":"db/migrations/088_dev057_central_employee_relationship.sql","sourceSha256":"c9f9f06837fd3362acd59a0e333126f5c5691c2481382faeaae45eea5283897c","appliedSha256":"2bffe1ef09b6baf673692a5515a6ff5e96249f8f2fd2cce81caa99cfabddaa08"})
export const CENTRAL_EMPLOYEE_ENTRY = Object.freeze({"order":87,"version":"dev057-orgmaster-089","path":"db/migrations/089_dev057_targeted_lifecycle_session_invalidation.sql","sourceSha256":"5917a43083f05a029c04fbc99923f1eb0b8cb04cd3770aa5fd2ac13d0118a605","appliedSha256":"5f22936fff9f5796ccd1df8fd012bd16042a4546e64832664eb627f151087d5d"})
export const CENTRAL_EMPLOYEE_ENTRIES = Object.freeze([CENTRAL_EMPLOYEE_PREVIOUS_ENTRY,CENTRAL_EMPLOYEE_ENTRY])
export const CENTRAL_EMPLOYEE_MODE='DEV057_CENTRAL_EMPLOYEE_APPEND'
export const CENTRAL_EMPLOYEE_088_REPLAY_MODE='DEV057_CENTRAL_EMPLOYEE_088_REPLAY'
export const CENTRAL_EMPLOYEE_SLICE='057-CENTRAL-EMPLOYEE'
export const CENTRAL_EMPLOYEE_088_REMEDIATION=Object.freeze({kind:'CENTRAL_EMPLOYEE_RELATIONSHIP',
 migrationEntries:Object.freeze([CENTRAL_EMPLOYEE_PREVIOUS_ENTRY]),contractVersion:'orgmaster.principal-employee-relationship.v1'})
export const CENTRAL_EMPLOYEE_REMEDIATION=Object.freeze({kind:'CENTRAL_EMPLOYEE_RELATIONSHIP',
 migrationEntries:Object.freeze([CENTRAL_EMPLOYEE_ENTRY]),contractVersion:'orgmaster.principal-employee-relationship.v1'})
const fail=code=>{throw Object.assign(new Error(code),{code})}
const identity=({order,version,path,sourceSha256,appliedSha256})=>({order,version,path,sourceSha256,appliedSha256})
export function assertCentralEmployeeEntries(entries){
 if(entries?.length!==87)fail('MIGRATION_SET_DRIFT')
 assertAppAdminFullEntries(entries.slice(0,-2))
 if(canonicalize(entries.slice(-2).map(identity))!==canonicalize(CENTRAL_EMPLOYEE_ENTRIES.map(identity)))fail('CENTRAL_EMPLOYEE_MIGRATION_SET_INVALID')
 return entries
}
export function assertCentralEmployee088Entries(entries){
 if(entries?.length!==86)fail('CENTRAL_EMPLOYEE_088_HISTORY_INVALID')
 assertAppAdminFullEntries(entries.slice(0,-1))
 if(canonicalize(identity(entries.at(-1)))!==canonicalize(CENTRAL_EMPLOYEE_PREVIOUS_ENTRY))fail('CENTRAL_EMPLOYEE_088_HISTORY_INVALID')
 return entries
}
export function assertCentralEmployeeAppend(before,after){
 const historical088=before?.entries?.length===85&&after?.entries?.length===86
 const current089=before?.entries?.length===86&&after?.entries?.length===87
 if(!historical088&&!current089)fail('CENTRAL_EMPLOYEE_APPEND_INVALID')
 if(historical088){assertAppAdminFullEntries(before.entries);assertCentralEmployee088Entries(after.entries)}
 else{
  assertAppAdminFullEntries(before.entries.slice(0,-1))
  if(canonicalize(identity(before.entries.at(-1)))!==canonicalize(CENTRAL_EMPLOYEE_PREVIOUS_ENTRY))fail('CENTRAL_EMPLOYEE_APPEND_INVALID')
  assertCentralEmployeeEntries(after.entries)
 }
 const inputs=({sourceRevision,manifestSha256,entries,...rest})=>rest
 if(before.baselineCount!==10||canonicalize(inputs(before))!==canonicalize(inputs(after))
  ||canonicalize(before.entries)!==canonicalize(after.entries.slice(0,-1)))fail('CENTRAL_EMPLOYEE_APPEND_INVALID')
 const {sourceRevision,manifestSha256,...body}=after
 return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:1,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertCentralEmployeeReleaseAuthority(readiness,authorization,intent=null){
 return assertEmployeeQualificationReleaseAuthority(readiness,authorization,intent,{
  slice:CENTRAL_EMPLOYEE_SLICE,remediation:CENTRAL_EMPLOYEE_REMEDIATION,releaseMode:CENTRAL_EMPLOYEE_MODE})
}
export function assertEmployeeQualificationReleaseAuthority(readiness,authorization,intent,{slice,remediation,releaseMode}){
 const same=(a,b)=>canonicalize(a)===canonicalize(b)
 if(readiness?.schemaVersion!=='orgmaster.routine-release-readiness.v1'
  ||authorization?.schemaVersion!=='orgmaster.routine-release-authorization.v1'
  ||authorization.authorizationBasis!=='OPERATOR_INVOKED_DEPLOY_PRODUCTION'
  ||[readiness,authorization].some(row=>row.ownerApplicationId!=='orgmaster'||row.devId!=='DEV-057'
   ||row.slice!==slice||!same(row.remediation,remediation)||row.appArtifactReuse
   ||(intent&&(row.sourceRevision!==intent.sourceRevision||row.releaseId!==intent.releaseId
    ||!intent.baselineIntentRef||!same(row.baselineIntentRef,intent.baselineIntentRef)))))fail('CENTRAL_EMPLOYEE_AUTHORITY_INVALID')
 const toolRef=readiness.toolRotationRef??null
 if(!same(toolRef,authorization.toolRotationRef??null)
  ||(toolRef&&(!intent||!same(toolRef,intent.infraReceiptRef)
   ||Object.keys(toolRef).sort().join(',')!=='sha256,uri'
   ||!/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri??'')
   ||!/^[a-f0-9]{64}$/u.test(toolRef.sha256??''))))fail('CENTRAL_EMPLOYEE_AUTHORITY_INVALID')
 return {releaseMode,remediation}
}
