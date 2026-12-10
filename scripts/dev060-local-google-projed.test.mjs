import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import {parseGoogleProjedSetupArgs,validateGoogleProjedSetupConfig,writeGoogleProjedAttemptReport,GOOGLE_PROJED_TASK_DIRECTORY,GOOGLE_R4_TASK_DIRECTORY} from './lib/dev060-local-google-projed.mjs'

const args=()=>['--config',path.resolve('private-fixture.json'),'--command-id',randomUUID(),'--person-command-id',randomUUID(),'--source-ref-sha256','a'.repeat(64)]
const config=()=>({format:'orgmaster.local-host.v1',mode:'integrated',origin:'http://localhost:12010',
 migratorUrl:'postgresql://owner:fixture@127.0.0.1:53461/jenfu_local_shared_daily',
 databaseUrl:'postgresql://runtime:fixture@127.0.0.1:53461/jenfu_local_shared_daily',disposableDataDirectory:GOOGLE_PROJED_TASK_DIRECTORY,
 environment:{JENFU_FIREBASE_PROJECT_ID:'jenfu-platform-nonprod',JENFU_IDENTITY_ISSUER:'https://securetoken.google.com/jenfu-platform-nonprod'}})
test('owner setup accepts only fixed receipt identifiers and a digest; no identity/credential/grant override',()=>{
 assert.equal(parseGoogleProjedSetupArgs([...args(),'--prepare'],{}).prepare,true)
 for(const flag of ['--id-token','--issuer','--subject','--principal','--employee','--role','--sql','--force'])
  assert.throws(()=>parseGoogleProjedSetupArgs([...args(),flag,'forbidden'],{}),/ARGUMENTS_FORBIDDEN/)
 assert.throws(()=>parseGoogleProjedSetupArgs([...args(),'--config',path.resolve('other.json')],{}),/ARGUMENTS_FORBIDDEN/)
 assert.throws(()=>parseGoogleProjedSetupArgs([...args(),'--prepare','--status'],{}),/ARGUMENTS_FORBIDDEN/)
})
test('production or Cloud Run cannot invoke even the local setup parser',()=>{
 for(const env of [{NODE_ENV:'production'},{K_SERVICE:'orgmaster-prod'},{K_REVISION:'revision'}])
  assert.throws(()=>parseGoogleProjedSetupArgs(args(),env),/ARGUMENTS_FORBIDDEN/)
})
test('exact task binding is admitted; daily, formal, standalone and mismatched provider/DB/root are denied before a connection',()=>{
 assert.deepEqual(validateGoogleProjedSetupConfig(config()),{host:'127.0.0.1',port:53461,database:'jenfu_local_shared_daily'})
 for(const mutate of [c=>{c.mode='standalone'},c=>{c.origin='http://localhost:1010'},
  c=>{c.migratorUrl=c.migratorUrl.replace('53461','51870')},c=>{c.migratorUrl=c.migratorUrl.replace('127.0.0.1','10.1.2.3')},
  c=>{c.migratorUrl=c.migratorUrl.replace('jenfu_local_shared_daily','jenfu_prod')},c=>{c.databaseUrl=c.databaseUrl.replace('53461','51870')},
  c=>{c.disposableDataDirectory=path.resolve('other-postgres')},c=>{c.environment.JENFU_FIREBASE_PROJECT_ID='jenfu-platform-prod'},
  c=>{c.environment.JENFU_IDENTITY_ISSUER='urn:jenfu:local-principal-sandbox'}]){
  const value=config();mutate(value);assert.throws(()=>validateGoogleProjedSetupConfig(value),/TARGET_FORBIDDEN/)
 }
})
test('same command replay and repeated status retain every original observation without EEXIST or rewriting',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'orgmaster-google-projed-report-'))
 try{
  const report={commandId:randomUUID(),receipt:{mappingRevision:'7'},result:'PASS_FOR_RECORDED_SCOPE'}
  const first=writeGoogleProjedAttemptReport(directory,report),bytes=fs.readFileSync(first.outputFile)
  const replay=writeGoogleProjedAttemptReport(directory,report)
  const status1=writeGoogleProjedAttemptReport(directory,report,{status:true}),status2=writeGoogleProjedAttemptReport(directory,report,{status:true})
  assert.equal(new Set([first,replay,status1,status2].map(r=>r.outputFile)).size,4)
  assert.deepEqual(fs.readFileSync(first.outputFile),bytes)
  for(const value of [first,replay,status1,status2])assert.deepEqual(JSON.parse(fs.readFileSync(value.outputFile)).receipt,report.receipt)
 }finally{fs.rmSync(directory,{recursive:true})}
})

test('explicit R4 proof binds generation, digest and physical target without relaxing the legacy target',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'orgmaster-google-r4-binding-'))
 try{
  const generation=randomUUID(),referenceFile=path.join(directory,'provider-reference.json')
  const reference={kind:'provider-metadata-only-for-local-preauthorization',status:'PASS',project:'jenfu-platform-nonprod',writes:0,realGoogleLogin:'NOT_RUN',
   target:{host:'127.0.0.1',port:53461,database:'jenfu_local_shared_daily',generation,sandboxId:'shared-daily',dataDirectory:GOOGLE_R4_TASK_DIRECTORY}}
  const bytes=JSON.stringify(reference);fs.writeFileSync(referenceFile,bytes)
  const bound={...config(),origin:'http://localhost:13010',disposableDataDirectory:GOOGLE_R4_TASK_DIRECTORY,
   r4ProviderBinding:{referenceFile,referenceSha256:createHash('sha256').update(bytes).digest('hex'),generation}}
  assert.deepEqual(validateGoogleProjedSetupConfig(bound),{host:'127.0.0.1',port:53461,database:'jenfu_local_shared_daily'})
  const noBinding={...bound};delete noBinding.r4ProviderBinding
  assert.throws(()=>validateGoogleProjedSetupConfig(noBinding),/TARGET_FORBIDDEN/)
  for(const change of [c=>{c.r4ProviderBinding.generation=randomUUID()},c=>{c.r4ProviderBinding.referenceSha256='0'.repeat(64)},
   c=>{c.disposableDataDirectory=path.resolve('other-cluster')}]){
   const changed=structuredClone(bound);change(changed);assert.throws(()=>validateGoogleProjedSetupConfig(changed),/R4_BINDING_INVALID/)
  }
  reference.target.database='jenfu_prod';const changedBytes=JSON.stringify(reference);fs.writeFileSync(referenceFile,changedBytes)
  bound.r4ProviderBinding.referenceSha256=createHash('sha256').update(changedBytes).digest('hex')
  assert.throws(()=>validateGoogleProjedSetupConfig(bound),/R4_BINDING_INVALID/)
 }finally{fs.rmSync(directory,{recursive:true})}
})