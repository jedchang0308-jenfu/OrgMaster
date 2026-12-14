import fs from 'node:fs'
import {canonicalize,sha256} from './lib/dev012-production-capacity-runner.mjs'
import {assertSixSystemAdmission,DB_FREE_CONTROLLERS,verifyOfficialAdmissionSource,verifySixSystemCapacityAdmission} from './lib/dev038-six-system-capacity-admission.mjs'
import {executeOrgmasterCapacityAdmission} from './dev038-orgmaster-capacity-admission.mjs'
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

test('same-source historical admission can still be inspected but cannot replace first-owner proof',async()=>{
 const config=JSON.parse(fs.readFileSync('config/dev-038/six-system-capacity-rehearsal.json')),now=new Date('2026-11-30T19:00:00Z'),stamp='2026-11-30T18:30:00Z',h='a'.repeat(64),revision='a'.repeat(40)
 const seal=core=>({...core,receiptSha256:sha256(canonicalize(core))})
 const benchmark=seal({schemaVersion:'jenfu.dev038.six-system-capacity-receipt.v1',contractSha256:config.contractSha256,denominator:{total:68},syntheticDatabase:{cleanupStatus:'PASS',remainingDatabaseCount:0,productionDatabaseWrites:false},releaseAuthority:false,credentialMaterialPresent:false,productionAdmissionRequired:true,qualificationScope:'SIX_SYSTEM_38_SAME_SIZE_ISOLATED_SYNTHETIC_ONLY',sourceRevisions:{platform:revision,aiPdm:revision,orgMaster:revision,fms:revision,projed:revision,greaseTrap:revision},completedAt:stamp})
 const intent={ownerApplicationId:'orgmaster',releaseId:'ORGMASTER-URL-REGRESSION',sourceRevision:revision},profile={application:{id:'orgmaster'},target:{projectId:'jenfu-platform-prod'},artifact:{releaseBucket:'jenfu-platform-prod-orgmaster-release'}}
 const value=seal({schemaVersion:'jenfu.dev038.six-system-capacity-admission.v1',...intent,status:'QUALIFIED',releaseAuthority:false,productionAdmissionRequired:true,qualifiedAt:stamp,expiresAt:'2026-12-01T18:30:00Z',benchmark,benchmarkRef:{uri:'gs://jenfu-platform-prod-platform-release/receipts/dev-038/capacity/sample.json',sha256:h},benchmarkVerification:{status:'PASS',benchmarkReceiptSha256:benchmark.receiptSha256,nativeJobName:'dev012-capacity-aaaaaaaaaaaa',nativeLogSha256:h,nativeJobSha256:h,runnerInputsSha256:h,runnerSourceRevision:revision,runnerImageDigest:'asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform-migration-runner@sha256:'+h},bindings:bindings.map(row=>({...row,sourceRevision:revision,sourceProofSha256:h,imageDigest:'asia-east1-docker.pkg.dev/jenfu-platform-prod/example-release/app@sha256:'+h}))})
 assert.equal(assertSixSystemAdmission({value,intent,profile,now}),value)
 const receipt={capacityAdmissionRef:{uri:`gs://${profile.artifact.releaseBucket}/receipts/releases/${intent.releaseId}/six-system-capacity-admission.json`,sha256:h}}
 await assert.rejects(verifySixSystemCapacityAdmission({intent,profile,transport:{readJson:async()=>({value})},receipt,now}),/SERVING_BASELINE_REQUIRED/)
})
test('fresh capacity reads every services page from serving.knative.dev before evaluating the production inventory',async()=>{
 const {intent,profile,value,receipt,now}=splitFixture()
 const urls=[],transport={readJson:async()=>({value}),request:async raw=>{
  if(raw.startsWith('https://sqladmin.googleapis.com/'))return {databaseVersion:'POSTGRES_17',settings:{tier:'db-custom-1-3840',availabilityType:'ZONAL',dataDiskSizeGb:'20',dataDiskType:'PD_SSD',databaseFlags:[{name:'max_connections',value:'100'}]}}
  const url=new URL(raw);urls.push(url);assert.equal(url.origin,'https://asia-east1-run.googleapis.com');assert.equal(url.pathname,'/apis/serving.knative.dev/v1/namespaces/jenfu-platform-prod/services');assert.equal(url.searchParams.get('limit'),'100')
  if(urls.length===1)return {items:[],metadata:{continue:'next-services-page'}}
  assert.equal(url.searchParams.get('continue'),'next-services-page');throw new Error('COMPLETE_SERVICES_PAGINATION_OBSERVED')
 }}
 await assert.rejects(verifySixSystemCapacityAdmission({intent,profile,transport,receipt,now}),/COMPLETE_SERVICES_PAGINATION_OBSERVED/)
 assert.equal(urls.length,2)
})

// Approved synthetic measurement, simulated issuer, transport and native inventory.
// No credentials, provider access or production writes.
const hash = value => sha256(canonicalize(value))
const bytesHash = value => sha256(canonicalize(value)+'\n')
function seal(value,key='receiptSha256') {
  delete value[key]
  value[key]=hash(value)
  return value
}
function splitFixture(mutate=()=>{}) {
  const pins=JSON.parse(fs.readFileSync('config/dev-038/six-serving-1214.json'))
  const benchmark=JSON.parse(fs.readFileSync('scripts/lib/test-fixtures/dev038-six-measurement-1214.json'))
  const {benchmarkRef,benchmarkGeneration,benchmarkReceiptSha256,nativeJobName,runnerSourceRevision,
    runnerImageDigest,runnerSourceLockRef,runnerProvenanceRef}=pins
  const now=new Date('2026-12-14T09:00:00Z'), validatorSourceRevision='b'.repeat(40)
  const ref=(owner,file)=>({uri:'gs://jenfu-platform-prod-'+owner+'-release/receipts/releases/TEST/'+file+'.json',sha256:hash(file)})
  const intent={ownerApplicationId:'orgmaster',releaseId:'ORGMASTER-DEV057-TEST',sourceRevision:'a'.repeat(40)}
  const profile={application:{id:'orgmaster'},target:{projectId:'jenfu-platform-prod'},artifact:{releaseBucket:'jenfu-platform-prod-orgmaster-release'}}
  const current=[], services={}, revisions={}
  const rows=Object.entries(pins.bindings).map(([id,pin])=>{
    const {service:serviceName,pool:poolMax}=SIX_SYSTEM_CAPACITY[id]
    const {revision,sourceRevision,imageDigest}=pin, uid='service-'+id, revisionUid='revision-'+id
    const generation='5', targets=[{percent:100,revision}], stamp='2026-12-12T00:00:00Z'
    services[serviceName]={uid,generation,observedGeneration:generation,terminalCondition:{state:'CONDITION_SUCCEEDED'},
      trafficStatuses:targets,updateTime:stamp,latestCreatedRevision:revision}
    revisions[serviceName]={metadata:{name:revision,uid:revisionUid,annotations:{'autoscaling.knative.dev/maxScale':'1'}},
      spec:{containers:[{image:imageDigest}]}}
    const common={applicationId:id,serviceName,poolMax,sourceRevision,imageDigest}
    current.push({...common,sourceProofSha256:hash('candidate-'+id)})
    const owner={orgmaster:'orgmaster',platform:'platform','ai-pdm':'aipdm'}[id]
    return {...common,sourceProofSha256:hash(id),revision,serviceUpdatedAt:stamp,revisionCreatedAt:stamp,
      nativeProofSha256:hash({uid,generation,targets,revisionUid,image:imageDigest}),
      ...(owner?{intentRef:ref(owner,'intent'),factorySha256:hash(id)}:{evidenceSha256:hash(id)})}
  })
  const receipt={baselineIntentRef:rows.find(r=>r.applicationId==='orgmaster').intentRef,holdingRevision:'orgmaster-prod-dev038-hold-aaaaaaaaaaaa'}
  const expiresAt=new Date(Date.parse(benchmark.completedAt)+168*3600000).toISOString()
  const common={runnerSourceRevision,runnerImageDigest,runnerInputsSha256:hash('inputs'),validatorSourceRevision,benchmarkReceiptSha256}
  const baseline={schemaVersion:'jenfu.dev038.six-serving-baseline.v1',bindings:rows,...common,benchmarkGeneration,expiresAt,
    runnerSourceLockRef,runnerProvenanceRef,validatorSourceLockRef:ref('platform','source-lock'),providerBuildSha256:hash('build'),
    toolProofSha256:hash('tool'),ancestrySha256:hash('ancestry'),inputEquivalence:{
      schemaVersion:'jenfu.dev012.runner-tool-input-equivalence.v1',originalSourceRevision:runnerSourceRevision,
      currentSourceRevision:validatorSourceRevision,originalManifestSha256:hash('inputs'),currentManifestSha256:hash('inputs'),
      inputCount:10,recipeSha256:hash('recipe')}}
  const verification={...common,status:'PASS',nativeJobName,nativeLogSha256:hash('log'),nativeJobSha256:hash('job'),servingBaseline:baseline}
  const q={schemaVersion:'jenfu.dev038.verified-scoped-qualification.v1',benchmark,benchmarkRef,verification,
    sourceLockRef:baseline.validatorSourceLockRef,runnerProvenanceRef,toolProofSha256:baseline.toolProofSha256,status:'QUALIFIED',releaseAuthority:false}
  const servingQualificationRef={uri:`gs://jenfu-platform-prod-platform-release/receipts/dev-038/capacity-qualified/${runnerSourceRevision}/${nativeJobName}.json`}
  const value={schemaVersion:'jenfu.dev038.six-system-capacity-admission.v1',...intent,benchmark,benchmarkRef,
    benchmarkVerification:verification,servingQualificationRef,status:'QUALIFIED',releaseAuthority:false,
    productionAdmissionRequired:true,bindings:current,qualifiedAt:benchmark.completedAt,expiresAt}
  mutate({value,baseline,verification,benchmark,q})
  seal(benchmark)
  seal(baseline,'baselineSha256')
  servingQualificationRef.sha256=bytesHash(seal(q))
  seal(value)
  receipt.capacityAdmissionRef={uri:`gs://${profile.artifact.releaseBucket}/receipts/releases/${intent.releaseId}/six-system-capacity-admission.json`,sha256:bytesHash(value)}
  const reads=[]
  const transport={
    async readJson(r,bucket){
      reads.push(bucket)
      assert.ok(r.uri.startsWith('gs://'+bucket+'/receipts/'))
      if(r.uri===receipt.capacityAdmissionRef.uri)return {value}
      if(r.uri===servingQualificationRef.uri)return {value:q}
      assert.deepEqual(r,benchmarkRef)
      return {value:benchmark,metadata:{generation:pins.benchmarkGeneration}}
    },
    async request(raw){
      const url=new URL(raw), last=url.pathname.split('/').at(-1)
      if(url.hostname==='sqladmin.googleapis.com')return {databaseVersion:'POSTGRES_17',settings:{tier:'db-custom-1-3840',
        availabilityType:'ZONAL',dataDiskSizeGb:'20',dataDiskType:'PD_SSD',databaseFlags:[{name:'max_connections',value:'100'}]}}
      if(last==='services')return {items:[...Object.keys(services),...Object.keys(DB_FREE_CONTROLLERS)].map(name=>({metadata:{name}}))}
      if(last==='revisions'){
        const name=url.searchParams.get('labelSelector').split('=')[1]
        return {items:[revisions[name]??{metadata:{name:name+'-1'},spec:{containers:[{image:DB_FREE_CONTROLLERS[name].image}]}}]}
      }
      if(last==='executions')return {items:[]}
      assert.ok(services[last],raw)
      return services[last]
    }
  }
  return {value,receipt,profile,intent,transport,reads,now,services,inventory:revisions,allowOriginal:true}
}

test('operator checks official qualification and generation, workflow consumes only its release-bound object',async()=>{
  const f=splitFixture()
  await verifyOfficialAdmissionSource(f)
  assert.deepEqual(f.reads,[f.profile.artifact.releaseBucket,...Array(2).fill('jenfu-platform-prod-platform-release')])
  f.reads.length=0
  assert.equal((await verifySixSystemCapacityAdmission(f)).total,68)
  assert.deepEqual(f.reads,[f.profile.artifact.releaseBucket])
  for(const [path,alter] of [
    ['/capacity-qualified/',r=>{r.value.toolProofSha256=hash('substitution')}],
    ['/capacity/',r=>{r.metadata.generation='1'}],
    ['/capacity/',r=>{r.value={...r.value,runs:[]}}]
  ]){
    const g=splitFixture(), read=g.transport.readJson
    g.transport.readJson=async (ref,bucket)=>{const r=await read(ref,bucket);if(ref.uri.includes(path))alter(r);return r}
    await assert.rejects(verifyOfficialAdmissionSource(g),/SERVING_BASELINE_INVALID/)
  }
})

test('resealing cannot hide a missing peer, role override, runner mismatch, tool drift or later qualification',()=>{
  for(const mutate of [
    ({baseline:b})=>b.bindings.pop(),
    ({baseline:b})=>b.bindings[1]=b.bindings[0],
    ({baseline:b})=>b.bindings[0].revision+='-changed',
    ({baseline:b})=>b.bindings[0].serviceUpdatedAt='2026-12-14T08:00:00Z',
    ({baseline:b})=>delete b.bindings[4].nativeProofSha256,
    ({baseline:b})=>b.bindings[3].imageDigest=b.bindings[1].imageDigest,
    ({baseline:b})=>b.bindings[0].sourceRevision=b.runnerSourceRevision,
    ({baseline:b})=>b.benchmarkGeneration='1',
    ({baseline:b})=>b.runnerSourceLockRef=b.validatorSourceLockRef,
    ({baseline:b})=>b.validatorSourceRevision=b.runnerSourceRevision,
    ({baseline:b})=>delete b.ancestrySha256,
    ({baseline:b})=>b.inputEquivalence.currentManifestSha256=hash('drift'),
    ({verification:v})=>v.runnerSourceRevision=v.validatorSourceRevision,
    ({verification:v})=>delete v.servingBaseline,
    ({verification:v,value,benchmark})=>{
      delete v.servingBaseline
      delete v.validatorSourceRevision
      delete value.servingQualificationRef
      v.runnerSourceRevision=benchmark.sourceRevisions.platform
    },
    ({verification:v})=>v.ownerApplicationId='platform',
    ({value:v})=>v.bindings[2].poolMax=6,
    ({value:v})=>v.bindings[0].sourceRevision=v.sourceRevision,
    ({value:v})=>v.bindings[1].imageDigest=v.bindings[3].imageDigest,
    ({value:v})=>v.qualifiedAt='2026-12-14T08:30:00Z',
    ({value:v})=>v.orgmasterAdvance={},
    ({value:v})=>v.servingQualificationRef.uri+='-other',
    ({benchmark:b})=>b.runs[0].queryErrors++,
    ({q})=>q.releaseAuthority=true
  ]) assert.throws(()=>assertSixSystemAdmission(splitFixture(mutate)),/DEV038_CAPACITY/,String(mutate))
  const f=splitFixture()
  f.value.servingQualificationRef.sha256=f.value.benchmark.receiptSha256
  seal(f.value)
  assert.throws(()=>assertSixSystemAdmission(f),/SERVING_BASELINE_INVALID/)
  const g=splitFixture()
  assert.throws(()=>assertSixSystemAdmission({...g,now:new Date(g.value.expiresAt)}),/ADMISSION_INVALID/)
})

test('release, serving revision, same-name resource and traffic drift fail before maintenance',async()=>{
  for(const mutate of [
    f=>f.receipt.capacityAdmissionRef.uri=f.receipt.capacityAdmissionRef.uri.replace(f.intent.releaseId,'OTHER'),
    f=>f.receipt.baselineIntentRef={...f.receipt.baselineIntentRef,sha256:hash('other')},
    f=>f.intent.previousRevision='orgmaster-prod-other',
    f=>f.services['projed-prod'].uid='other',
    f=>f.inventory['jf-fms-prod'].metadata.uid='other',
    f=>f.services['ai-pdm-prod'].trafficStatuses[0].percent=99,
    f=>f.services['jenfu-platform-prod'].trafficStatuses[0].revision='jenfu-platform-prod-missing',
    f=>f.services['orgmaster-prod'].trafficStatuses[0].revision=f.inventory['orgmaster-prod'].metadata.name='orgmaster-prod-same-image'
  ]){
    const f=splitFixture()
    mutate(f)
    await assert.rejects(verifySixSystemCapacityAdmission(f),/DEV038_CAPACITY/,String(mutate))
  }
})

test('owner wrapper validates Platform-produced admission before write and checks the immutable readback',async()=>{
  for(const drift of ['none','before','after']){
    const f=splitFixture()
    const sourceLockRef={uri:'gs://'+f.profile.artifact.releaseBucket+'/receipts/releases/TEST/source-lock.json',sha256:hash('source')}
    const input={schemaVersion:'jenfu.dev038.orgmaster-capacity-admission-input.v1',releaseId:f.intent.releaseId,sourceLockRef,
      qualificationRef:f.value.servingQualificationRef,
      ownerBindings:['platform','orgmaster','ai-pdm'].map(id=>({profilePath:id,root:id,baselineIntentRef:f.receipt.baselineIntentRef})),
      pinnedBindings:['fms','projed','grease-trap'].map(applicationId=>({applicationId,evidencePath:'fixture'}))}
    let writes=0
    const read=f.transport.readJson
    f.transport.readJson=(ref,bucket)=>ref===sourceLockRef?{value:f.intent}:read(ref,bucket)
    f.transport.putJson=async()=>{
      writes++
      if(drift==='after')f.value.bindings.pop()
      return {ref:f.receipt.capacityAdmissionRef}
    }
    const result=executeOrgmasterCapacityAdmission({input,transport:f.transport,now:()=>f.now,
      verifySource:async()=>({profile:f.profile}),readProfile:async id=>({application:{id}}),
      produceAdmission:async({transport})=>{
        if(drift==='before'){f.value.bindings[1].sourceRevision=f.intent.sourceRevision;seal(f.value)}
        return transport.putJson(f.receipt.capacityAdmissionRef.uri,f.value,{bucket:f.profile.artifact.releaseBucket,prefix:'receipts'})
      }})
    if(drift==='none')assert.deepEqual((await result).ref,f.receipt.capacityAdmissionRef)
    else await assert.rejects(result,/DEV038_CAPACITY/)
    assert.equal(writes,drift==='before'?0:1)
  }
})
