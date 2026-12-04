import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertGovernanceUpdateEntries } from './dev070-governance-update-migration.mjs'

export const EMPLOYEE_LINK_ENTRY = Object.freeze({order:79,version:'dev057-orgmaster-082',
 path:'db/migrations/082_dev057_projed_employee_links.sql',
 sourceSha256:'f46bf11a006dca05e2c59020b13f5eb78ab4c5d64aca1336b59c000163710786',
 appliedSha256:'4d013474faa67391504149f3c783396ebf7219bed93027c67c9607cd8e26f401'})
export const EMPLOYEE_LINK_MODE='DEV057_PROJED_EMPLOYEE_LINK_APPEND'
export const EMPLOYEE_LINK_SLICE='057-PROJED-EMPLOYEE-LINK'
export const EMPLOYEE_LINK_REMEDIATION=Object.freeze({kind:'PROJED_EMPLOYEE_LINK',
 migrationEntries:Object.freeze([EMPLOYEE_LINK_ENTRY]),contractVersion:'orgmaster.projed-employee-link.v1'})
const fail=code=>{throw Object.assign(new Error(code),{code})}
const identity=({order,version,path,sourceSha256,appliedSha256})=>({order,version,path,sourceSha256,appliedSha256})
export function assertEmployeeLinkEntries(entries){
 if(entries?.length!==79)fail('MIGRATION_SET_DRIFT')
 assertGovernanceUpdateEntries(entries.slice(0,-1))
 if(canonicalize(identity(entries.at(-1)))!==canonicalize(EMPLOYEE_LINK_ENTRY))fail('EMPLOYEE_LINK_MIGRATION_SET_INVALID')
 return entries
}
export function assertEmployeeLinkAppend(before,after){
 assertGovernanceUpdateEntries(before?.entries);assertEmployeeLinkEntries(after?.entries)
 const inputs=({sourceRevision,manifestSha256,entries,...rest})=>rest
 if(before.baselineCount!==10||canonicalize(inputs(before))!==canonicalize(inputs(after))
  ||canonicalize(before.entries)!==canonicalize(after.entries.slice(0,-1)))fail('EMPLOYEE_LINK_APPEND_INVALID')
 const {sourceRevision,manifestSha256,...body}=after
 return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:1,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertEmployeeLinkReleaseAuthority(readiness,authorization,intent=null){
 const same=(a,b)=>canonicalize(a)===canonicalize(b)
 if(readiness?.schemaVersion!=='orgmaster.routine-release-readiness.v1'
  ||authorization?.schemaVersion!=='orgmaster.routine-release-authorization.v1'
  ||authorization.authorizationBasis!=='OPERATOR_INVOKED_DEPLOY_PRODUCTION'
  ||[readiness,authorization].some(row=>row.ownerApplicationId!=='orgmaster'||row.devId!=='DEV-057'
   ||row.slice!==EMPLOYEE_LINK_SLICE||!same(row.remediation,EMPLOYEE_LINK_REMEDIATION)||row.appArtifactReuse
   ||(intent&&(row.sourceRevision!==intent.sourceRevision||row.releaseId!==intent.releaseId
    ||!intent.baselineIntentRef||!same(row.baselineIntentRef,intent.baselineIntentRef)))))fail('EMPLOYEE_LINK_AUTHORITY_INVALID')
 const toolRef=readiness.toolRotationRef??null
 if(!same(toolRef,authorization.toolRotationRef??null)
  ||(toolRef&&(!intent||!same(toolRef,intent.infraReceiptRef)
   ||Object.keys(toolRef).sort().join(',')!=='sha256,uri'
   ||!/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri??'')
   ||!/^[a-f0-9]{64}$/u.test(toolRef.sha256??''))))fail('EMPLOYEE_LINK_AUTHORITY_INVALID')
 return {releaseMode:EMPLOYEE_LINK_MODE,remediation:EMPLOYEE_LINK_REMEDIATION}
}
