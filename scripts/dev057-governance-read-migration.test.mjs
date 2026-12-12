import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,buildDev040OwnerMigrationBundle,buildDev040MigrationBundleForIntent,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs} from './dev040-deploy-production.mjs'
import {GOVERNANCE_READ_ENTRIES,GOVERNANCE_READ_ENTRY,GOVERNANCE_READ_MODE,GOVERNANCE_READ_SLICE,GOVERNANCE_READ_REMEDIATION,assertGovernanceReadEntries,assertGovernanceReadAppend,assertGovernanceReadReleaseAuthority} from './lib/dev057-governance-read-migration.mjs'
import {GOVERNANCE_READ_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
import {assertReviewedOrgmasterMigrationEntries} from './lib/dev057-projed-principal-migration.mjs'
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'))
const profile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const n1c=buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json'))
const files=new Map([...profile.migrations.entries,...GOVERNANCE_READ_ENTRIES].map(e=>[e.path,readFileSync(new URL('../'+e.path,import.meta.url))]))
const build=(revision='a'.repeat(40),executionMode='full_release')=>buildDev040OwnerMigrationBundle(profile,n1c,files,revision,{releaseMode:GOVERNANCE_READ_MODE,executionMode})
const complete=build().bundle
const entryCount=GOVERNANCE_READ_ENTRY.order
const pendingCount=GOVERNANCE_READ_ENTRIES.length
const previous={...complete,sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,90)}

test('governance release appends only the exact reviewed readers to the protected 90-entry baseline',()=>{
 assert.equal(complete.entries.length,entryCount)
 assert.equal(assertGovernanceReadEntries(complete.entries),complete.entries)
 assert.equal(assertReviewedOrgmasterMigrationEntries(complete.entries),complete.entries)
 assert.deepEqual(complete.entries.slice(90).map(e=>e.path.match(/\/(\d{3})_/u)[1]),['096','097','098','099','100','101','102','103','104','105','106','107','108','109','110'])
 assert.equal(assertGovernanceReadAppend(previous,complete).pendingMigrationCount,pendingCount)
 for(const entry of GOVERNANCE_READ_ENTRIES){
   assert.equal(sourceSha256(files.get(entry.path)),entry.sourceSha256)
   assert.equal(sourceSha256(unwrapMigrationTransaction(files.get(entry.path))),entry.appliedSha256)
 }
 for(const index of [0,89,90,entryCount-1]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertGovernanceReadAppend(previous,changed))}
 for(const count of [88,89,91,92,95])assert.throws(()=>assertGovernanceReadAppend({...previous,entries:complete.entries.slice(0,count)},complete))
 assert.throws(()=>assertGovernanceReadEntries([...complete.entries,complete.entries.at(-1)]))
 const renamed=structuredClone(complete);renamed.entries[90].name='unreviewed_name';assert.throws(()=>assertGovernanceReadEntries(renamed.entries))
 const swapped=structuredClone(complete);[swapped.entries[90],swapped.entries[91]]=[swapped.entries[91],swapped.entries[90]];assert.throws(()=>assertGovernanceReadEntries(swapped.entries))
})

test('adopted governance manifest remains readable in later ordinary releases and in the sealed owner continuation',()=>{
 const ordinary=buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{expectedManifestSha256:complete.manifestSha256,executionMode:'full_release'}).bundle
 assert.equal(ordinary.entries.length,entryCount)
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 for(const executionMode of ['full_release','migration_only']) {
   assert.equal(buildDev040MigrationBundleForIntent(profile,n1c,files,intent,executionMode).bundle.manifestSha256,complete.manifestSha256)
   assert.equal(build('a'.repeat(40),executionMode).bundle.manifestSha256,complete.manifestSha256)
 }
 assert.equal(buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{expectedManifestSha256:complete.manifestSha256,executionMode:'full_release'}).bundle.manifestSha256,complete.manifestSha256)
 assert.throws(()=>buildDev040OwnerMigrationBundle(profile,n1c,files,'a'.repeat(40),{expectedManifestSha256:'0'.repeat(64),executionMode:'full_release'}),/MIGRATION_MANIFEST_MISMATCH/)
 const changed=new Map(files);changed.set(GOVERNANCE_READ_ENTRIES[0].path,Buffer.from('BEGIN;\nSELECT 1;\nCOMMIT;\n'))
 assert.throws(()=>buildDev040MigrationBundle(profile,n1c,changed,'a'.repeat(40),{releaseMode:GOVERNANCE_READ_MODE}))
})

test('governance CLI and authority retain the closed owner target and reject mixed append instructions',()=>{
 const flag='--dev057-governance-read-append'
 assert.equal(parseDeployProductionArgs([flag]).dev057GovernanceReadAppend,true)
 assert.equal(parseDeployProductionArgs([flag,'--migration-only']).migrationOnly,true)
 for(const other of [flag,'--dev057-erp-expense-append','--dev057-central-employee-append','--dev070-app-admin-full-append','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs([flag,other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-GOVERNANCE-READ',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-057',slice:GOVERNANCE_READ_SLICE,remediation:GOVERNANCE_READ_REMEDIATION}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertGovernanceReadReleaseAuthority(readiness,authorization,intent).releaseMode,GOVERNANCE_READ_MODE)
 for(const change of [{ownerApplicationId:'projed'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'057-ERP-EXPENSE'},{authorizationBasis:'UNREVIEWED'},{appArtifactReuse:{}},{toolRotationRef:{uri:'gs://other',sha256:'c'.repeat(64)}}])assert.throws(()=>assertGovernanceReadReleaseAuthority(readiness,{...authorization,...change},intent))
 assert.equal(GOVERNANCE_READ_TARGET.entryCount,entryCount)
 assert.equal(GOVERNANCE_READ_TARGET.job,'orgmaster-prod-migration-runner')
 assert.equal(GOVERNANCE_READ_TARGET.login,'orgmaster-prod-migrator@jenfu-platform-prod.iam')
 assert.deepEqual(GOVERNANCE_READ_TARGET.allowedExistingLedgerCounts,Array.from({length:pendingCount+1},(_,index)=>90+index))
 assert.throws(()=>parseOrgmasterRunnerArgs(['--migration-mode','ARBITRARY_SQL']))
})

test('governance receipt requires the complete ledger and exact planned append count and retained cross-database denials',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:entryCount,applied:pendingCount,replayed:90,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=(core,pendingMigrationCount=pendingCount)=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:GOVERNANCE_READ_MODE,pendingMigrationCount}})
 for(const applied of Array.from({length:pendingCount+1},(_,index)=>index))assert.doesNotThrow(()=>check({...base,applied,replayed:entryCount-applied}))
 for(const change of [{ledgerCount:entryCount-1},{applied:pendingCount+1,replayed:89},{crossDatabaseDenials:[]},{database:'jenfu_dev'},{replayed:91}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
 for(const count of [0,1,pendingCount-1,pendingCount+1])assert.throws(()=>check(base,count),/MIGRATION_RECEIPT_INVALID/)
})
