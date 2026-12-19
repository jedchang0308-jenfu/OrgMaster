import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,buildDev040OwnerMigrationBundle,buildDev040MigrationBundleForIntent,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256,createMigrationBundle} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs,selectDeployMigrationMode} from './dev040-deploy-production.mjs'
import {ERP_EXPENSE_ENTRIES,ERP_EXPENSE_ENTRY,ERP_EXPENSE_MODE,ERP_EXPENSE_SLICE,ERP_EXPENSE_REMEDIATION,assertErpExpenseEntries,assertErpExpenseAppend,assertErpExpenseReleaseAuthority} from './lib/dev057-erp-expense-migration.mjs'
import {ERP_EXPENSE_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'))
const currentProfile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const profile=structuredClone(currentProfile)
assert.equal(profile.migrations.entries.length,118)
const files=new Map([...profile.migrations.entries,...ERP_EXPENSE_ENTRIES].map(entry=>[entry.path,readFileSync(new URL('../'+entry.path,import.meta.url))]))
const complete=buildDev040MigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40),{releaseMode:ERP_EXPENSE_MODE,executionMode:'full_release'}).bundle
const previous={...complete,sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,124)}

test('ordinary owner releases keep the 118-entry baseline without requiring ERP files or foundation',()=>{
 const ordinaryFiles=new Map(profile.migrations.entries.map(entry=>[entry.path,files.get(entry.path)]))
 const ordinary=buildDev040OwnerMigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),ordinaryFiles,'a'.repeat(40)).bundle
 assert.equal(ordinary.entries.length,118)
 assert.equal(ordinary.entries.some(entry=>ERP_EXPENSE_ENTRIES.some(erp=>erp.path===entry.path)),false)
 assert.equal(buildDev040MigrationBundleForIntent(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),ordinaryFiles,{sourceRevision:'a'.repeat(40),migrationManifestSha256:ordinary.manifestSha256}).bundle.manifestSha256,ordinary.manifestSha256)
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 assert.equal(buildDev040MigrationBundleForIntent(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,intent).bundle.manifestSha256,complete.manifestSha256)
 assert.equal(buildDev040OwnerMigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40),{expectedManifestSha256:complete.manifestSha256,executionMode:'full_release'}).bundle.manifestSha256,complete.manifestSha256)
 assert.throws(()=>buildDev040MigrationBundleForIntent(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,intent,'migration_only'),/ERP_EXPENSE_FULL_RELEASE_REQUIRED/)
})

test('ERP expense authority appends the exact ERP authority and native catalog with the late Portal guard and scoped reader',()=>{
 for (const entry of ERP_EXPENSE_ENTRIES) {
 const bytes=files.get(entry.path)
 assert.equal(sourceSha256(bytes),entry.sourceSha256)
 assert.equal(sourceSha256(unwrapMigrationTransaction(bytes)),entry.appliedSha256)
 }
 assert.equal(assertErpExpenseEntries(complete.entries),complete.entries)
 assert.equal(assertErpExpenseAppend(previous,complete).pendingMigrationCount,9)
 for(const count of [88,89,90,92,105,107,109,115,118,119,120,121,122,123,125,131]) assert.throws(()=>assertErpExpenseAppend({...previous,entries:complete.entries.slice(0,count)},complete))
 assert.deepEqual(complete.entries.slice(118,124).map(e=>[e.order,e.version]),[[119,'dev057-orgmaster-124'],[120,'dev057-orgmaster-094'],[121,'dev057-orgmaster-095'],[122,'dev057-orgmaster-125'],[123,'dev057-orgmaster-126'],[124,'dev057-orgmaster-127']])
 assert.equal(selectDeployMigrationMode({dev057ErpExpenseAppend:true},profile,previous),ERP_EXPENSE_MODE)
 assert.equal(selectDeployMigrationMode({},profile,complete),ERP_EXPENSE_MODE)
 assert.notEqual(selectDeployMigrationMode({},profile,previous),ERP_EXPENSE_MODE)
 assert.throws(()=>assertErpExpenseAppend(complete,complete))
 for(const index of [0,78,79,84,86,87,90,108,115,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertErpExpenseAppend(previous,changed))}
 assert.throws(()=>assertErpExpenseAppend({...previous,entries:previous.entries.slice(0,79)},complete))
 assert.throws(()=>assertErpExpenseEntries([...complete.entries,complete.entries.at(-1)]))
})

test('ERP expense authority CLI and authority bind exact immutable sequence and reject mixed append authority',()=>{
 const flag='--dev057-erp-expense-append'
 assert.equal(parseDeployProductionArgs([flag]).dev057ErpExpenseAppend,true)
 for(const other of ['--dev057-central-employee-append','--dev070-app-admin-full-append','--dev057-projet-signin-append','--migration-only','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs([flag,other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-ERP-EXPENSE',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-057',slice:ERP_EXPENSE_SLICE,remediation:ERP_EXPENSE_REMEDIATION}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertErpExpenseReleaseAuthority(readiness,authorization,intent).releaseMode,ERP_EXPENSE_MODE)
 for(const change of [{ownerApplicationId:'projed'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'057-PROJED-EMPLOYEE-LINK'},{toolRotationRef:{uri:'gs://other',sha256:'c'.repeat(64)}}])assert.throws(()=>assertErpExpenseReleaseAuthority(readiness,{...authorization,...change},intent))
 assert.equal(ERP_EXPENSE_TARGET.entryCount,133)
 assert.deepEqual(ERP_EXPENSE_TARGET.allowedExistingLedgerCounts,[124,125,126,127,128,129,130,131,132,133])
 assert.throws(()=>parseOrgmasterRunnerArgs(['--migration-mode','ARBITRARY_SQL']))
})

test('ERP expense authority receipt requires the full 133-entry ledger and nine R3.2 migrations',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:133,applied:9,replayed:124,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=core=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:ERP_EXPENSE_MODE,pendingMigrationCount:9}})
 for(const applied of [0,9])assert.doesNotThrow(()=>check({...base,applied,replayed:133-applied}))
 for(const change of [{ledgerCount:122},{applied:10,replayed:123},{crossDatabaseDenials:[]},{database:'jenfu_dev'}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
})

test('ordinary build reconstructs the sealed adopted ERP manifest without granting append authority',()=>{
 const source=buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json'))
 const context={releaseMode:'ROUTINE_UNCHANGED_RUNTIME',executionMode:'full_release',expectedManifestSha256:complete.manifestSha256}
 const build=(overrides={},inputs=files)=>buildDev040OwnerMigrationBundle(profile,source,inputs,complete.sourceRevision,{...context,...overrides})
 const prefix=createMigrationBundle({target:{ownerApplicationId:'orgmaster',ledger:profile.migrations.ledger,baselineCount:profile.migrations.baselineCount},sourceRevision:complete.sourceRevision,entries:previous.entries})
 const expectedManifestSha256=prefix.bundle.manifestSha256
 assert.equal(build({releaseMode:null,expectedManifestSha256}).bundleSha256,prefix.bundleSha256)
 assert.equal(buildDev040MigrationBundleForIntent(profile,source,files,{sourceRevision:complete.sourceRevision,migrationManifestSha256:expectedManifestSha256}).bundleSha256,prefix.bundleSha256)
 const prepared=build({releaseMode:null})
 assert.equal(build().bundleSha256,prepared.bundleSha256)
 assert.equal(build().bundle.entries.length,complete.entries.length)
 assert.throws(()=>build({expectedManifestSha256:'0'.repeat(64)}),/MIGRATION_MANIFEST_MISMATCH/)
 assert.throws(()=>build({executionMode:'migration_only'}))
 assert.throws(()=>build({releaseMode:'UNKNOWN'}))
 const incomplete=new Map(files)
 incomplete.delete(ERP_EXPENSE_ENTRIES.at(-1).path)
 assert.throws(()=>build({},incomplete),/MIGRATION_MANIFEST_MISMATCH/)
})
