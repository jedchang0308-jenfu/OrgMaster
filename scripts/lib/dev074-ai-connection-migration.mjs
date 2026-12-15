import {canonicalize,sha256} from './dev012-production-migration-runner.mjs'
import {assertLoginPerformanceEntries} from './dev057-login-performance-migration.mjs'
import {readFileSync} from 'node:fs'
const fail=code=>{throw Object.assign(new Error(code),{code})},same=(a,b)=>canonicalize(a)===canonicalize(b)
export const AI_CONNECTION_MODE='DEV074_AI_CONNECTION_APPEND'
export const AI_CONNECTION_SLICE='074-AI-CONNECTION'
export const AI_CONNECTION_BASELINE_COUNT=116
export const AI_CONNECTION_ENTRIES=Object.freeze([
  {
    "order": 117,
    "version": "dev074-orgmaster-122",
    "path": "db/migrations/122_dev074_ai_native_sessions.sql",
    "sourceSha256": "e701e07eaf37a3d1edd62f200c018256b36cec7eb982101129d10cabe37888bf",
    "appliedSha256": "cf2674e42701cec5d09e1c2d95949c7cd5d42f25ccdaec7306498f31fec80bbe"
  },
  {
    "order": 118,
    "version": "dev074-orgmaster-123",
    "path": "db/migrations/123_dev074_projed_notification_readback.sql",
    "sourceSha256": "6b0930a8336a5c43a4a1a2a198e1eb000db101a618d7c4f0f8871794a5f75b2b",
    "appliedSha256": "57efd29f736c74af9f2cd03aacd38aa44757578c1d609e36316dfaee287a6a13"
  }
].map(Object.freeze))
export const AI_CONNECTION_ENTRY=AI_CONNECTION_ENTRIES.at(-1)
export const AI_CONNECTION_PENDING=AI_CONNECTION_ENTRIES
export const AI_CONNECTION_LEDGER_COUNTS=Object.freeze([116,117,118])
export const AI_PRODUCTION_ENV=Object.freeze(JSON.parse(readFileSync(new URL('../../config/ai-app/production-v1.json',import.meta.url),'utf8')))
export const AI_CONNECTION_REMEDIATION=Object.freeze({kind:'AI_NATIVE_CONNECTION',migrationEntries:AI_CONNECTION_ENTRIES,contractVersion:'jenfu.ai-app.v1'})
const identity=({order,version,path,sourceSha256,appliedSha256})=>({order,version,path,sourceSha256,appliedSha256})
export function assertAiConnectionEntries(entries){
 if(!Array.isArray(entries)||entries.length!==118)fail('AI_CONNECTION_MIGRATION_SET_INVALID')
 assertLoginPerformanceEntries(entries.slice(0,116))
 if(!same(entries.slice(116).map(identity),AI_CONNECTION_ENTRIES)||entries.slice(116).some(e=>e.name!=null&&e.name!==e.path.split('/').at(-1).replace(/^\d{3}_/u,'').replace(/\.sql$/u,'')))fail('AI_CONNECTION_MIGRATION_SET_INVALID')
 return entries
}
export function assertAiConnectionAppend(before,after){
 assertAiConnectionEntries(after?.entries)
 const inputs=({sourceRevision,manifestSha256,entries,...rest})=>rest
 if(before?.entries?.length!==116||before.baselineCount!==10||!same(inputs(before),inputs(after))||!same(before.entries,after.entries.slice(0,116)))fail('AI_CONNECTION_APPEND_INVALID')
 const {sourceRevision,manifestSha256,...body}=after
 return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:2,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertAiConnectionReleaseAuthority(readiness,authorization,intent=null){
 const deny=()=>fail('AI_CONNECTION_AUTHORITY_INVALID')
 if(readiness?.schemaVersion!=='orgmaster.routine-release-readiness.v1'||authorization?.schemaVersion!=='orgmaster.routine-release-authorization.v1'||authorization.authorizationBasis!=='OPERATOR_INVOKED_DEPLOY_PRODUCTION')deny()
 for(const row of [readiness,authorization])if(row.ownerApplicationId!=='orgmaster'||row.devId!=='DEV-074'||row.slice!==AI_CONNECTION_SLICE||!same(row.remediation,AI_CONNECTION_REMEDIATION)||row.appArtifactReuse||(intent&&(row.sourceRevision!==intent.sourceRevision||row.releaseId!==intent.releaseId||!intent.baselineIntentRef||!same(row.baselineIntentRef,intent.baselineIntentRef))))deny()
 const tool=readiness.toolRotationRef??null
 if(!same(tool,authorization.toolRotationRef??null))deny()
 if(tool&&(!intent||!same(tool,intent.infraReceiptRef)||Object.keys(tool).sort().join(',')!=='sha256,uri'||!/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(tool.uri??'')||!/^[a-f0-9]{64}$/u.test(tool.sha256??'')))deny()
 return {releaseMode:AI_CONNECTION_MODE,remediation:AI_CONNECTION_REMEDIATION}
}
// Only the reviewed six new public values may differ; secret versions and all
// prior runtime settings remain byte-equivalent to the released predecessor.
export function assertAiRuntimeAppend(before,after){
 const plain=after?.plainEnvironment
 if(!plain||Object.entries(AI_PRODUCTION_ENV).some(([k,v])=>plain[k]!==v))fail('AI_CONNECTION_RUNTIME_CHANGED')
 const strip=o=>({...o,plainEnvironment:Object.fromEntries(Object.entries(o.plainEnvironment??{}).filter(([k])=>!(k in AI_PRODUCTION_ENV))),...(o.template?{template:{...o.template,containers:o.template.containers?.map(c=>({...c,env:c.env?.filter(e=>!(e.name in AI_PRODUCTION_ENV))}))}}:{})})
 if(Object.keys(AI_PRODUCTION_ENV).some(k=>k in (before?.plainEnvironment??{}))||!same(strip(before),strip(after)))fail('AI_CONNECTION_RUNTIME_CHANGED')
 return true
}
