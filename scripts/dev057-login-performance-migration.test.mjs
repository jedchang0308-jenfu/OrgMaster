import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {AI_CONNECTION_MODE} from './lib/dev074-ai-connection-migration.mjs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,buildDev040OwnerMigrationBundle,buildDev040MigrationBundleForIntent,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs,selectDeployMigrationMode,freezeLoginMaintenanceSource,assertLoginMaintenanceSource} from './dev040-deploy-production.mjs'
import {reviewedAppendPlan,LOGIN_APPEND_START,LOGIN_PERFORMANCE_ENTRIES,LOGIN_PERFORMANCE_ENTRY,LOGIN_PERFORMANCE_MODE,LOGIN_PERFORMANCE_SLICE,LOGIN_PERFORMANCE_REMEDIATION,assertLoginPerformanceEntries,assertLoginPerformanceAppend,assertLoginPerformanceReleaseAuthority} from './lib/dev057-login-performance-migration.mjs'
import {LOGIN_PERFORMANCE_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
import {assertReviewedOrgmasterMigrationEntries} from './lib/dev057-projed-principal-migration.mjs'
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'))
const profile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const n1c=buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json'))
const files=new Map([...profile.migrations.entries,...LOGIN_PERFORMANCE_ENTRIES].map(e=>[e.path,readFileSync(new URL('../'+e.path,import.meta.url))]))
const build=(revision='a'.repeat(40),executionMode='full_release')=>buildDev040OwnerMigrationBundle(profile,n1c,files,revision,{releaseMode:LOGIN_PERFORMANCE_MODE,executionMode})
const complete=build().bundle
const entryCount=LOGIN_PERFORMANCE_ENTRY.order
const pendingCount=entryCount-LOGIN_APPEND_START
const previous={...complete,sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,LOGIN_APPEND_START)}
const maintenance='--db-free-maintenance-ref=gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-LOGIN-APPEND/db-free-maintenance.json#sha256='+'c'.repeat(64)

test('login performance release appends only the exact reviewed readers to the protected released baseline',()=>{
 assert.equal(complete.entries.length,entryCount)
 assert.equal(assertLoginPerformanceEntries(complete.entries),complete.entries)
 assert.equal(assertReviewedOrgmasterMigrationEntries(complete.entries),complete.entries)
 assert.deepEqual(complete.entries.slice(105).map(e=>e.path.match(/\/(\d{3})_/u)[1]),['111','112','113','114','115','116','117','118','119','120','121'])
 assert.equal(assertLoginPerformanceAppend(previous,complete).pendingMigrationCount,pendingCount)
 for(const entry of LOGIN_PERFORMANCE_ENTRIES){
   assert.equal(sourceSha256(files.get(entry.path)),entry.sourceSha256)
   assert.equal(sourceSha256(unwrapMigrationTransaction(files.get(entry.path))),entry.appliedSha256)
 }
 for(const index of [0,104,105,entryCount-1]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertLoginPerformanceAppend(previous,changed))}
 for(const count of [90,104,105,106,108])assert.throws(()=>assertLoginPerformanceAppend({...previous,entries:complete.entries.slice(0,count)},complete))
 assert.throws(()=>assertLoginPerformanceEntries([...complete.entries,complete.entries.at(-1)]))
 const renamed=structuredClone(complete);renamed.entries[105].name='unreviewed_name';assert.throws(()=>assertLoginPerformanceEntries(renamed.entries))
 const swapped=structuredClone(complete);[swapped.entries[105],swapped.entries[106]]=[swapped.entries[106],swapped.entries[105]];assert.throws(()=>assertLoginPerformanceEntries(swapped.entries))
})

test('adopted login performance manifest remains readable in later ordinary releases and in the sealed owner continuation',()=>{
 const ordinary=buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{expectedManifestSha256:complete.manifestSha256,executionMode:'full_release'}).bundle
 assert.equal(ordinary.entries.length,entryCount)
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 for(const executionMode of ['full_release','migration_only']) {
   assert.equal(buildDev040MigrationBundleForIntent(profile,n1c,files,intent,executionMode).bundle.manifestSha256,complete.manifestSha256)
   assert.equal(build('a'.repeat(40),executionMode).bundle.manifestSha256,complete.manifestSha256)
 }
 assert.equal(buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{expectedManifestSha256:complete.manifestSha256,executionMode:'full_release'}).bundle.manifestSha256,complete.manifestSha256)
 assert.throws(()=>buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{expectedManifestSha256:'0'.repeat(64),executionMode:'full_release'}),/MIGRATION_MANIFEST_MISMATCH/)
 const changed=new Map(files);changed.set(LOGIN_PERFORMANCE_ENTRIES[0].path,Buffer.from('BEGIN;\nSELECT 1;\nCOMMIT;\n'))
 assert.throws(()=>buildDev040MigrationBundle(profile,n1c,changed,'a'.repeat(40),{releaseMode:LOGIN_PERFORMANCE_MODE}))
})

test('login performance CLI and authority retain the closed owner target and reject mixed append instructions',()=>{
 const flag='--dev057-login-performance-append'
 assert.equal(parseDeployProductionArgs([flag,maintenance]).dev057LoginPerformanceAppend,true)
 assert.equal(parseDeployProductionArgs([flag,maintenance,'--migration-only']).migrationOnly,true)
 for(const other of [[],['--migration-only'],['--prepare-only']])assert.throws(()=>parseDeployProductionArgs([flag,...other]),/BINDING_REQUIRED/)
 for(const other of [flag,'--dev057-governance-read-append','--dev057-erp-expense-append','--dev057-central-employee-append','--dev070-app-admin-full-append','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs([flag,maintenance,other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-LOGIN-PERFORMANCE',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-057',slice:LOGIN_PERFORMANCE_SLICE,remediation:LOGIN_PERFORMANCE_REMEDIATION}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertLoginPerformanceReleaseAuthority(readiness,authorization,intent).releaseMode,LOGIN_PERFORMANCE_MODE)
 for(const change of [{ownerApplicationId:'projed'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'057-ERP-EXPENSE'},{authorizationBasis:'UNREVIEWED'},{appArtifactReuse:{}},{toolRotationRef:{uri:'gs://other',sha256:'c'.repeat(64)}}])assert.throws(()=>assertLoginPerformanceReleaseAuthority(readiness,{...authorization,...change},intent))
 assert.equal(LOGIN_PERFORMANCE_TARGET.entryCount,entryCount)
 assert.equal(LOGIN_PERFORMANCE_TARGET.job,'orgmaster-prod-migration-runner')
 assert.equal(LOGIN_PERFORMANCE_TARGET.login,'orgmaster-prod-migrator@jenfu-platform-prod.iam')
 assert.deepEqual(LOGIN_PERFORMANCE_TARGET.allowedExistingLedgerCounts,Array.from({length:pendingCount+1},(_,index)=>LOGIN_APPEND_START+index))
 assert.throws(()=>parseOrgmasterRunnerArgs(['--migration-mode','ARBITRARY_SQL']))
})

test('login performance receipt requires the complete ledger and exact planned append count and retained cross-database denials',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:entryCount,applied:pendingCount,replayed:LOGIN_APPEND_START,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=(core,pendingMigrationCount=pendingCount)=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:LOGIN_PERFORMANCE_MODE,pendingMigrationCount}})
 for(const applied of Array.from({length:pendingCount+1},(_,index)=>index))assert.doesNotThrow(()=>check({...base,applied,replayed:entryCount-applied}))
 for(const change of [{ledgerCount:entryCount-1},{applied:pendingCount+1,replayed:104},{crossDatabaseDenials:[]},{database:'jenfu_dev'},{replayed:91}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
 for(const count of [0,pendingCount+1,pendingCount+2])assert.throws(()=>check(base,count),/MIGRATION_RECEIPT_INVALID/)
})

test('reconstruct the exact prior generation by intent, never authorize a truncated or changed baseline',()=>{
 const prior=structuredClone(profile)
 prior.migrations.entries=prior.migrations.entries.slice(0,LOGIN_APPEND_START)
 const sourceRevision='c'.repeat(40)
 const old=buildDev040MigrationBundle(prior,n1c,files,sourceRevision).bundle
 for(const executionMode of ['full_release','migration_only']) {
   const intent={sourceRevision,migrationManifestSha256:old.manifestSha256}
   assert.deepEqual(buildDev040MigrationBundleForIntent(profile,n1c,files,intent,executionMode).bundle,old)
   const ordinary=()=>buildDev040OwnerMigrationBundle(profile,n1c,files,sourceRevision,{expectedManifestSha256:old.manifestSha256,executionMode})
   // Migration-only must never select an earlier generation by hash alone.
   if(executionMode==='migration_only')assert.throws(ordinary,/MIGRATION_MANIFEST_MISMATCH/)
   else assert.deepEqual(ordinary().bundle,old)
 }
 assert.equal(assertLoginPerformanceAppend(old,complete).pendingMigrationCount,pendingCount)
 prior.migrations.entries[106].sourceSha256='0'.repeat(64)
 assert.throws(()=>buildDev040MigrationBundle(prior,n1c,files,sourceRevision),/LOGIN_PERFORMANCE_MIGRATION_SET_INVALID/)
})

test('new source reconstructs the sealed 105-entry intent and continues ordinary replay without append authority',()=>{
 const old=buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{releaseMode:'DEV057_GOVERNANCE_READ_APPEND',executionMode:'full_release'})
 assert.equal(old.bundle.entries.length,105)
 for(const mode of ['full_release','migration_only']) {
  assert.equal(buildDev040MigrationBundleForIntent(profile,n1c,files,{sourceRevision:'a'.repeat(40),migrationManifestSha256:old.bundle.manifestSha256},mode).bundle.manifestSha256,old.bundle.manifestSha256)
 }
 assert.equal(buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{expectedManifestSha256:old.bundle.manifestSha256,executionMode:'full_release'}).bundle.manifestSha256,old.bundle.manifestSha256)
 assert.equal(buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40)).bundle.entries.length,profile.migrations.entries.length)
})

import {assertSessionCanonicalSourceCoverageEntries} from './lib/dev057-session-principal-pair-postgres-qc.mjs'
test('canonical fixture rejects uncomposed direct or conventional dynamic producer rewrites, retaining ordinary reads',()=>{
 const source = body => [{file:'113_future_producer.sql',source:body}]
 for(const body of [
  'CREATE OR REPLACE FUNCTION orgmaster_contract.read_orgmaster_session_principals_administration_v1() RETURNS void AS $$ SELECT 1 $$ LANGUAGE sql;',
  'ALTER VIEW orgmaster_core.v_effective_administrative_grants_v1 SET (security_barrier=true);',
  `DO $$ DECLARE body text:=pg_get_functiondef('orgmaster_contract.read_platform_administrator_grants_v1()'::regprocedure); BEGIN EXECUTE replace(body,'old','new'); END $$;`,
  `DO $$ DECLARE body text:=pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true); BEGIN EXECUTE 'CREATE OR REPLACE VIEW other AS '||body; END $$;`,
 ]) assert.throws(()=>assertSessionCanonicalSourceCoverageEntries(source(body)),/SESSION_CANONICAL_FIXTURE_SOURCE_UNCOVERED/)
 for(const body of [
  'SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_administration_v1();',
  'SELECT * FROM orgmaster_core.v_effective_administrative_grants_v1;',
  `SELECT pg_get_functiondef('orgmaster_contract.read_platform_administrator_grants_v1()'::regprocedure);`,
 ]) assert.doesNotThrow(()=>assertSessionCanonicalSourceCoverageEntries(source(body)))
})

test('CLI never hides a new current source behind the adopted 105-entry generation without append authority',()=>{
 const options=parseDeployProductionArgs([])
 const old={entries:profile.migrations.entries.slice(0,105)},current={entries:profile.migrations.entries}
 assert.equal(selectDeployMigrationMode(options,profile,old),null)
 assert.equal(buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{releaseMode:selectDeployMigrationMode(options,profile,old)}).bundle.entries.length,profile.migrations.entries.length)
 assert.equal(selectDeployMigrationMode(options,profile,current),AI_CONNECTION_MODE)
 const oldProfile={...profile,migrations:{...profile.migrations,entries:old.entries}}
 assert.equal(selectDeployMigrationMode(options,oldProfile,old),'DEV057_GOVERNANCE_READ_APPEND')
 assert.equal(selectDeployMigrationMode(parseDeployProductionArgs(['--dev057-login-performance-append',maintenance]),profile,old),LOGIN_PERFORMANCE_MODE)
})

test('capacity preflight freezes only this reviewed source and joins it byte-for-byte without dispatch',async()=>{
 const flags=['--dev057-login-performance-append','--freeze-maintenance-source']
 assert.equal(parseDeployProductionArgs([...flags,'--check']).freezeMaintenanceSource,true)
 for(const other of ['--migration-only','--prepare-only',maintenance,'--dev057-erp-expense-append'])
   assert.throws(()=>parseDeployProductionArgs([...flags,other]))
 assert.throws(()=>parseDeployProductionArgs([flags[1]]))
 const sourceLock={sourceRevision:complete.sourceRevision,migrationManifestSha256:complete.manifestSha256,
   observedAt:'2026-12-14T05:00:00Z',releaseId:'ORGMASTER-LOGIN-APPEND'}
 const writes=[]
 const input={profile,sourceLock,baselineBundle:previous,bundle:complete,verifySource:async()=>{},
   transport:{putJson:async(uri,value)=>{writes.push(uri);return {ref:{uri,sha256:sha256(Buffer.from(canonicalize(value)+'\n'))}}}}}
 assert.equal((await freezeLoginMaintenanceSource({...input,check:true})).sourceLockRef,null)
 await assert.rejects(freezeLoginMaintenanceSource({...input,verifySource:async()=>{throw new Error('QC')}}),/QC/)
 await assert.rejects(freezeLoginMaintenanceSource({...input,baselineBundle:complete}),/APPEND_INVALID/)
 await assert.rejects(freezeLoginMaintenanceSource({...input,sourceLock:{...sourceLock,migrationManifestSha256:'0'.repeat(64)}}),/SOURCE_MISMATCH/)
 assert.deepEqual(writes,[])
 const result=await freezeLoginMaintenanceSource(input)
 assert.equal(result.pendingMigrationCount,7)
 assert.equal(result.releaseAuthority,false)
 const bucket=profile.artifact.releaseBucket
 assert.deepEqual(writes,[`gs://${bucket}/receipts/releases/${sourceLock.releaseId}/source-lock.json`])
 const next={...sourceLock,observedAt:'2026-12-14T05:01:00Z'}
 assert.equal(assertLoginMaintenanceSource(next,sourceLock,result.sourceLockRef,bucket),sourceLock)
 for(const change of [{releaseId:'OTHER'},{migrationManifestSha256:'0'.repeat(64)},{sourceRevision:'f'.repeat(40)},{observedAt:'2026-12-14T04:00:00Z'}])
   assert.throws(()=>assertLoginMaintenanceSource({...next,...change},sourceLock,result.sourceLockRef,bucket),/SOURCE_MISMATCH/)
 assert.throws(()=>assertLoginMaintenanceSource(next,sourceLock,{...result.sourceLockRef,sha256:'f'.repeat(64)},bucket),/SOURCE_MISMATCH/)
})

test('the sealed 113/114 plan accepts resume and replay, rejects drift, truncation and extra input',()=>{
 const prior=complete.entries.slice(0,109)
 const plan=reviewedAppendPlan(prior,107,109)
 assert.deepEqual(plan.allowedExistingLedgerCounts,[107,108,109])
 for (const installed of plan.allowedExistingLedgerCounts) {
   assert.deepEqual(plan.pending.filter(row=>row.order>installed),prior.slice(installed))
 }
 for(const count of [0,106,108,109])assert.throws(()=>reviewedAppendPlan(prior,count,109))
 for(const entries of [prior.slice(0,-1),complete.entries,prior.toReversed()])assert.throws(()=>reviewedAppendPlan(entries,107,109))
 for(const field of ['sourceSha256','appliedSha256']) {
   const changed=structuredClone(prior)
   changed[107][field]='0'.repeat(64)
   assert.throws(()=>reviewedAppendPlan(changed,107,109))
 }
})
