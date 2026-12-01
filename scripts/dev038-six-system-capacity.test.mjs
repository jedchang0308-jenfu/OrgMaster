import fs from 'node:fs'
import {canonicalize,sha256} from './lib/dev012-production-capacity-runner.mjs'
import {verifySixSystemCapacityAdmission} from './lib/dev038-six-system-capacity-admission.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {SIX_SYSTEM_CAPACITY,evaluateSixSystemShape} from './lib/dev038-six-system-capacity-admission.mjs'
const bindings=Object.entries(SIX_SYSTEM_CAPACITY).map(([applicationId,row])=>({applicationId,serviceName:row.service,poolMax:row.pool,imageDigest:`${applicationId}@immutable`}))
const serving=()=>bindings.map(row=>({applicationId:row.applicationId,kind:'SERVING',maxInstances:1,poolMax:row.poolMax,imageDigest:row.imageDigest}))
test('six fixed source pools qualify 33 serving plus 5 operation slots plus 30 reserved below the unchanged exclusive70 gate',()=>{
 const result=evaluateSixSystemShape({bindings,resources:serving()});assert.equal(result.servingAndReplacementDemand,33);assert.equal(result.demand,38);assert.equal(result.total,68);assert.equal(result.releaseGateExclusive,70)
})
test('OrgMaster pool6 candidate replaces DB-free holding and cannot overlap old pool6',()=>{
 const original=serving(),rows=original.filter(row=>row.applicationId!=='orgmaster'),candidate={applicationId:'orgmaster',kind:'CANDIDATE',maxInstances:1,poolMax:6,imageDigest:'new@immutable'},holding={applicationId:'orgmaster',kind:'HOLDING',maxInstances:1,poolMax:0,dbFreeVerified:true,imageDigest:'holding@immutable'}
 assert.equal(evaluateSixSystemShape({bindings,resources:[...rows,holding,candidate]}).total,68)
 assert.throws(()=>evaluateSixSystemShape({bindings,resources:[...original,holding,candidate]}),/OLD_CANDIDATE_OVERLAP/)
})
test('unbound image, max2, forged holding and unknown resources cannot qualify',()=>{
 for(const mutate of [rows=>{rows[0].imageDigest='other'},rows=>{rows.find(row=>row.applicationId==='grease-trap').maxInstances=2},rows=>{rows[0]={...rows[0],kind:'HOLDING',poolMax:0}},rows=>{rows.push({applicationId:'unknown',kind:'SERVING',poolMax:1,maxInstances:1})}]){const rows=serving();mutate(rows);assert.throws(()=>evaluateSixSystemShape({bindings,resources:rows}),/DRIFT|SHAPE_INVALID|PROOF_INVALID|UNKNOWN_RESOURCE/)}
})
test('a concurrent job is rejected before a new owner release consumes the operation slots',()=>{assert.throws(()=>evaluateSixSystemShape({bindings,resources:serving(),activeExecutions:[{name:'running'}]}),/CONCURRENT_JOB_EXECUTION/)})

test('fresh capacity reads every services page from serving.knative.dev before evaluating the production inventory',async()=>{
 const config=JSON.parse(fs.readFileSync('config/dev-038/six-system-capacity-rehearsal.json')),now=new Date('2026-11-30T19:00:00Z'),stamp='2026-11-30T18:30:00Z',h='a'.repeat(64),revision='a'.repeat(40)
 const seal=core=>({...core,receiptSha256:sha256(canonicalize(core))})
 const benchmark=seal({schemaVersion:'jenfu.dev038.six-system-capacity-receipt.v1',contractSha256:config.contractSha256,denominator:{total:68},syntheticDatabase:{cleanupStatus:'PASS',remainingDatabaseCount:0,productionDatabaseWrites:false},releaseAuthority:false,credentialMaterialPresent:false,productionAdmissionRequired:true,qualificationScope:'SIX_SYSTEM_38_SAME_SIZE_ISOLATED_SYNTHETIC_ONLY',sourceRevisions:{platform:revision,aiPdm:revision,orgMaster:revision,fms:revision,projed:revision,greaseTrap:revision},completedAt:stamp})
 const intent={ownerApplicationId:'orgmaster',releaseId:'ORGMASTER-URL-REGRESSION',sourceRevision:revision},profile={application:{id:'orgmaster'},target:{projectId:'jenfu-platform-prod'},artifact:{releaseBucket:'jenfu-platform-prod-orgmaster-release'}}
 const value=seal({schemaVersion:'jenfu.dev038.six-system-capacity-admission.v1',...intent,status:'QUALIFIED',releaseAuthority:false,productionAdmissionRequired:true,qualifiedAt:stamp,expiresAt:'2026-12-01T18:30:00Z',benchmark,benchmarkRef:{uri:'gs://jenfu-platform-prod-platform-release/receipts/dev-038/capacity/sample.json',sha256:h},benchmarkVerification:{status:'PASS',benchmarkReceiptSha256:benchmark.receiptSha256,nativeJobName:'dev012-capacity-aaaaaaaaaaaa',nativeLogSha256:h,nativeJobSha256:h,runnerInputsSha256:h,runnerSourceRevision:revision,runnerImageDigest:'asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform-migration-runner@sha256:'+h},bindings:bindings.map(row=>({...row,sourceRevision:revision,sourceProofSha256:h,imageDigest:'asia-east1-docker.pkg.dev/jenfu-platform-prod/example-release/app@sha256:'+h}))})
 const urls=[],transport={readJson:async()=>({value}),request:async raw=>{
  if(raw.startsWith('https://sqladmin.googleapis.com/'))return {databaseVersion:'POSTGRES_17',settings:{tier:'db-custom-1-3840',availabilityType:'ZONAL',dataDiskSizeGb:'20',dataDiskType:'PD_SSD',databaseFlags:[{name:'max_connections',value:'100'}]}}
  const url=new URL(raw);urls.push(url);assert.equal(url.origin,'https://asia-east1-run.googleapis.com');assert.equal(url.pathname,'/apis/serving.knative.dev/v1/namespaces/jenfu-platform-prod/services');assert.equal(url.searchParams.get('limit'),'100')
  if(urls.length===1)return {items:[],metadata:{continue:'next-services-page'}}
  assert.equal(url.searchParams.get('continue'),'next-services-page');throw new Error('COMPLETE_SERVICES_PAGINATION_OBSERVED')
 }}
 await assert.rejects(verifySixSystemCapacityAdmission({intent,profile,transport,receipt:{capacityAdmissionRef:{uri:'own',sha256:h}},now}),/COMPLETE_SERVICES_PAGINATION_OBSERVED/)
 assert.equal(urls.length,2)
})
