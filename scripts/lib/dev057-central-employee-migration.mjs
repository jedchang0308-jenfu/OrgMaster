import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertAppAdminFullEntries } from './dev070-app-admin-full-migration.mjs'

export const CENTRAL_EMPLOYEE_ENTRY = Object.freeze({"order":86,"version":"dev057-orgmaster-088","path":"db/migrations/088_dev057_central_employee_relationship.sql","sourceSha256":"9dab4b501d641e6dea595c129b9f3e9e63dbb36079ba05dc79a9b110d087e070","appliedSha256":"dfdfcc4abf97655cfd9229075191a76abd5e3cc48955d46d922bdd9509e451f7"})
export const CENTRAL_EMPLOYEE_MODE='DEV057_CENTRAL_EMPLOYEE_APPEND'
export const CENTRAL_EMPLOYEE_SLICE='057-CENTRAL-EMPLOYEE'
export const CENTRAL_EMPLOYEE_REMEDIATION=Object.freeze({kind:'CENTRAL_EMPLOYEE_RELATIONSHIP',
 migrationEntries:Object.freeze([CENTRAL_EMPLOYEE_ENTRY]),contractVersion:'orgmaster.principal-employee-relationship.v1'})
const fail=code=>{throw Object.assign(new Error(code),{code})}
const identity=({order,version,path,sourceSha256,appliedSha256})=>({order,version,path,sourceSha256,appliedSha256})
export function assertCentralEmployeeEntries(entries){
 if(entries?.length!==86)fail('MIGRATION_SET_DRIFT')
 assertAppAdminFullEntries(entries.slice(0,-1))
 if(canonicalize(identity(entries.at(-1)))!==canonicalize(CENTRAL_EMPLOYEE_ENTRY))fail('CENTRAL_EMPLOYEE_MIGRATION_SET_INVALID')
 return entries
}
export function assertCentralEmployeeAppend(before,after){
 assertAppAdminFullEntries(before?.entries);assertCentralEmployeeEntries(after?.entries)
 const inputs=({sourceRevision,manifestSha256,entries,...rest})=>rest
 if(before.baselineCount!==10||canonicalize(inputs(before))!==canonicalize(inputs(after))
  ||canonicalize(before.entries)!==canonicalize(after.entries.slice(0,-1)))fail('CENTRAL_EMPLOYEE_APPEND_INVALID')
 const {sourceRevision,manifestSha256,...body}=after
 return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:1,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertCentralEmployeeReleaseAuthority(readiness,authorization,intent=null){
 const same=(a,b)=>canonicalize(a)===canonicalize(b)
 if(readiness?.schemaVersion!=='orgmaster.routine-release-readiness.v1'
  ||authorization?.schemaVersion!=='orgmaster.routine-release-authorization.v1'
  ||authorization.authorizationBasis!=='OPERATOR_INVOKED_DEPLOY_PRODUCTION'
  ||[readiness,authorization].some(row=>row.ownerApplicationId!=='orgmaster'||row.devId!=='DEV-057'
   ||row.slice!==CENTRAL_EMPLOYEE_SLICE||!same(row.remediation,CENTRAL_EMPLOYEE_REMEDIATION)||row.appArtifactReuse
   ||(intent&&(row.sourceRevision!==intent.sourceRevision||row.releaseId!==intent.releaseId
    ||!intent.baselineIntentRef||!same(row.baselineIntentRef,intent.baselineIntentRef)))))fail('CENTRAL_EMPLOYEE_AUTHORITY_INVALID')
 const toolRef=readiness.toolRotationRef??null
 if(!same(toolRef,authorization.toolRotationRef??null)
  ||(toolRef&&(!intent||!same(toolRef,intent.infraReceiptRef)
   ||Object.keys(toolRef).sort().join(',')!=='sha256,uri'
   ||!/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri??'')
   ||!/^[a-f0-9]{64}$/u.test(toolRef.sha256??''))))fail('CENTRAL_EMPLOYEE_AUTHORITY_INVALID')
 return {releaseMode:CENTRAL_EMPLOYEE_MODE,remediation:CENTRAL_EMPLOYEE_REMEDIATION}
}
